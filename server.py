"""FieldScout local single-user service."""
from pathlib import Path
import sys
ROOT=Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT/'.deps'))

from concurrent.futures import ThreadPoolExecutor
import json
import filecmp
import hashlib
import time
import uuid
import re
from flask import Flask, request, send_file, abort, jsonify
from vision import analyze, REFERENCE
from replay_data import REPLAY_VERSION

DATA=ROOT/'matches'
DATA.mkdir(exist_ok=True)
app=Flask(__name__,static_folder=str(ROOT/'dist/assets'),static_url_path='/assets')
app.config['MAX_CONTENT_LENGTH']=2*1024**3
jobs={}
worker=ThreadPoolExecutor(max_workers=1)


@app.before_request
def local_only():
    if request.host.split(':')[0] not in ('localhost','127.0.0.1'):
        abort(403)
    if request.method=='POST' and request.headers.get('X-FieldScout')!='local':
        abort(403)


@app.get('/')
@app.get('/index.html')
def index():
    # The same compiled client works standalone. Only this private, local
    # route should use the Python analyser and the existing disk library.
    html=(ROOT/'dist/index.html').read_text('utf8')
    return html.replace('data-mode="browser"', 'data-mode="server"', 1), {'Cache-Control':'no-store'}


def valid(key):
    if not re.fullmatch('[a-f0-9]{32}',key):
        abort(404)
    return key


@app.get('/api/video/<key>')
def video(key):
    path=REFERENCE if key=='sample' else DATA/(valid(key)+'.mp4')
    if not path.exists():
        abort(404)
    return send_file(path,conditional=True,mimetype='video/mp4')


def load_record(path):
    if not path.exists():
        abort(404)
    data=json.loads(path.read_text('utf8'))
    if (data.get('scene') or {}).get('version',0)>=REPLAY_VERSION:
        return data
    # Upgrade derived overlays in memory only. Preserve saved events,
    # scores and any user changes to the original scoreboard labels.
    media=data['media']
    cache=ROOT/'sample.json' if media=='sample' else DATA/'.replays'/(valid(media)+'.json')
    if cache.exists():
        extra=json.loads(cache.read_text('utf8'))
        data['scene']=extra['scene']
        if extra.get('reviewedTracks') and extra.get('tracks'):
            data.update(tracks=extra['tracks'],reviewedTracks=True)
        if data['teams']==extra.get('originalTeams'):
            data['teams']=extra['teams']
        impacts={e['t']:e['impact'] for e in extra['events'] if 'impact' in e}
        for e in data['events']:
            if e['t'] in impacts and e.get('source')=='vision':
                e['impact']=impacts[e['t']]
    return data


@app.get('/api/match/<key>')
def match(key):
    if key=='sample':
        return send_file(ROOT/'sample.json',max_age=0)
    data=load_record(DATA/(valid(key)+'.json'))
    if data['media']!='sample' and not data.get('reviewedTracks') and (data.get('scene') or {}).get('trackingVersion',0)<3:
        video_path=DATA/(valid(data['media'])+'.mp4')
        info=json.loads((ROOT/'src/vision/m11.json').read_text('utf8'))
        if video_path.exists() and video_path.stat().st_size==info['bytes']:
            with video_path.open('rb') as stream:
                data['verifiedPlayoff']=hashlib.file_digest(stream,'sha256').hexdigest()==info['sha256']
    return data


@app.get('/api/library')
def library():
    items=[]
    for path in sorted(DATA.glob('*.json'),key=lambda x:x.stat().st_mtime,reverse=True):
        data=load_record(path)
        items.append(dict(id=path.stem,name=data['name'],teams=data['teams'],saved=data['saved'],
                          score=data['scores'][-1][1:] if data['scores'] else []))
    return items


@app.post('/api/save')
def save():
    data=request.get_json()
    key=valid(data['id']) if data.get('id') else uuid.uuid4().hex
    media=data['media']
    if media!='sample' and not (DATA/(valid(media)+'.mp4')).exists():
        abort(404)
    data.update(id=key,saved=int(time.time()*1000))
    path=DATA/(key+'.json')
    tmp=DATA/(uuid.uuid4().hex+'.tmp')
    tmp.write_text(json.dumps(data,ensure_ascii=False,separators=(',',':')),encoding='utf8')
    tmp.replace(path)
    return dict(id=key,saved=data['saved'])


def process(key,path):
    try:
        review=None
        # Only reuse the manually marked trajectory for the identical recording.
        if REFERENCE.exists() and filecmp.cmp(path,REFERENCE,shallow=False):
            from sample import review
        data=analyze(path,lambda pct:jobs[key].update(progress=pct),review=review)
        if not review and data.get('supported'):
            # Reuse a locally reviewed path only for the very same source
            # recording. Floor positions and scores always come from this run.
            for cache in (DATA/'.replays').glob('*.json'):
                original=DATA/(cache.stem+'.mp4')
                if not original.exists() or original.stat().st_size!=path.stat().st_size:
                    continue
                prior=json.loads(cache.read_text('utf8'))
                if not prior.get('reviewedTracks') or not prior.get('digest'):
                    continue
                with path.open('rb') as stream:
                    if hashlib.file_digest(stream,'sha256').hexdigest()==prior['digest']:
                        data.update(tracks=prior['tracks'],reviewedTracks=True)
                        break
        data.update(media=key)
        jobs[key]=dict(result=data)
    except Exception as exc:
        app.logger.exception('Analysis failed')
        jobs[key]=dict(error=str(exc) if isinstance(exc,ValueError) else '无法分析此视频，请检查编码或文件完整性')
        path.unlink(missing_ok=True)


@app.post('/api/analyze')
def upload():
    file=request.files.get('video')
    if not file or not file.filename.lower().endswith('.mp4'):
        return jsonify(error='请选择 MP4 格式的比赛录像'),400
    key=uuid.uuid4().hex
    path=DATA/(key+'.mp4')
    file.save(path)
    if request.form.get('tracked')=='1':
        return jsonify(media=key)
    jobs[key]=dict(progress=0)
    worker.submit(process,key,path)
    return dict(job=key)


@app.get('/api/job/<key>')
def status(key):
    if key not in jobs:
        abort(404)
    state=jobs[key]
    if 'result' in state or 'error' in state:
        jobs.pop(key,None)
    return state


if __name__=='__main__':
    from werkzeug.serving import make_server
    import webbrowser
    address='http://127.0.0.1:52781'
    if '--open' in sys.argv:
        from urllib.request import build_opener, ProxyHandler
        try:
            with build_opener(ProxyHandler({})).open(address,timeout=2) as response:
                if b'FieldScout' in response.read(4096):
                    webbrowser.open(address)
                    sys.exit(0)
        except OSError:
            pass
    httpd=make_server('127.0.0.1',52781,app,threaded=True)
    print('FieldScout',address,flush=True)
    if '--open' in sys.argv:
        webbrowser.open(address)
    httpd.serve_forever()

