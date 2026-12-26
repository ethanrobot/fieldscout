"""Local heuristics for a stationary, head-on BIOBUZZ field camera."""
import json
from collections import deque
import cv2
import numpy as np
from broadcast import Broadcast, REFERENCE, ROOT
from replay_data import ReplayData
from tracking import refine, hive_peak, field_transform

FIELD = np.float32([[357,274],[611,274],[809,426],[151,426]])
PLANE = np.float32([[0,0],[240,0],[240,240],[0,240]])
H = cv2.getPerspectiveTransform(FIELD, PLANE)
BACK = np.linalg.inv(H)
FLOWERS = [(279,285),(446,250),(635,266),(574,329)]


class Tracker:
    def __init__(self):
        self.pos=np.float32([[20,44],[90,204],[130,205],[218,44]])
        self.vel=np.zeros_like(self.pos)
        self.history=[]
        self.last=0

    def step(self,frame,t):
        # Mask fixed rails and flower posts. Map dark chassis footprints into field space.
        gray=cv2.cvtColor(frame,cv2.COLOR_BGR2GRAY)
        dark=np.uint8(gray<105)*255
        dark[376:384]=0
        for x,y in FLOWERS:
            dark[y:y+68,x-10:x+10]=0
        warp=cv2.warpPerspective(dark,H,(240,240))
        density=cv2.boxFilter(warp,cv2.CV_32F,(19,31),borderType=cv2.BORDER_CONSTANT)
        density[:28]=density[:,:15]=density[:,222:]=density[219:]=0
        density[189:,203:]*=.46
        centers=[]
        for _ in range(7):
            _,v,_,(x,y)=cv2.minMaxLoc(density)
            centers.append([x,y,min(230,y+14),v])
            cv2.ellipse(density,(x,y),(24,44),0,0,360,0,-1)
        p=np.float32(centers)
        xy=p[:,[0,2]]
        screen=cv2.perspectiveTransform(p[None,:,:2].copy(),BACK)[0]
        blue=[]
        for x,y in screen.astype(int):
            b,g,r=cv2.split(frame[y-21:y+10,x-19:x+19].astype('int16'))
            blue.append(min(1,((b-r>49)&(b>105)&(g>70)).sum()/50))
        dt=max(.035,min(.3,t-self.last))
        pred=self.pos+self.vel*dt
        dist=np.linalg.norm(pred[:,None,:]-xy[None,:,:],axis=2)
        penalty=np.array(blue)[None,:]*np.array([[35],[35],[-15],[-15]])
        costs=dist+penalty+np.maximum(0,215-p[:,3])*.33
        delta=np.zeros_like(self.pos)
        for _ in range(4):
            i,j=np.unravel_index(costs.argmin(),costs.shape)
            if costs[i,j]>112:
                break
            if p[j,3]>75:
                delta[i]=np.clip(xy[j]-self.pos[i],-22,22)
            costs[i,:]=costs[:,j]=1e4
        self.vel=np.clip(.48*self.vel+.52*delta/dt,-180,180)
        self.pos+=delta*.78
        self.last=t
        if not self.history or t-self.history[-1][0]>=.14:
            self.history.append([t,*np.round(self.pos/2.4,1).astype(float).round(1).tolist()])

    def shooter(self,t,x,vx,side):
        past=min(self.history[-10:],key=lambda row:abs(row[0]-t+.38))
        pts=cv2.perspectiveTransform(np.float32([past[1:]])*2.4,BACK)[0]
        i=side*2
        return i+int(np.abs(pts[i:i+2,0]-(x-vx*.38)).argmin())


def balls(frame,prev,baseline=None):
    # Yellow pollen and red/blue nectar in motion above the floor.
    roi=frame[109:345,255:668]
    hsv=cv2.cvtColor(roi,cv2.COLOR_BGR2HSV)
    diff=cv2.absdiff(roi,prev[109:345,255:668])
    moving=np.uint8(np.max(diff,axis=2)>33)*255
    masks=[cv2.inRange(hsv,(14,48,155),(41,255,255)),
           cv2.inRange(hsv,(160,83,130),(179,255,255))|cv2.inRange(hsv,(0,95,148),(7,255,255)),
           cv2.inRange(hsv,(91,91,110),(127,255,255))]
    # A one-frame strobe can make the entire coloured rim "move" when
    # exposure returns to normal. Look for a change from before the flash too.
    if baseline is not None:
        before=cv2.absdiff(roi,baseline[109:345,255:668])
        changed=cv2.inRange(before,(0,0,0),(24,24,24))
        masks[1]&=~changed
        masks[2]&=~changed
    for color,mask in enumerate(masks):
        m=cv2.morphologyEx(mask & moving,cv2.MORPH_CLOSE,np.ones((3,3),np.uint8))
        for x,y,w,h,n in cv2.connectedComponentsWithStats(m)[2][1:]:
            if not (4<=w<=22 and 4<=h<=26 and 19<=n<=240 and .25<w/h<3):
                continue
            yield float(x+w/2+255),float(y+h/2+109),color


def nectar_approach(recent,t,x,y,c,prev):
    """Require three distinct frames on a compatible incoming path."""
    for t0,x0,y0 in prev:
        vx=(x-x0)/(t-t0)
        for t1,points in recent:
            if not .02<t0-t1<.16 or t-t1>.24:
                continue
            dt=t0-t1
            for x1,y1,c1 in points:
                if c1!=c or y1>=153 or not 2<y0-y1<49:
                    continue
                # Horizontal velocity should be roughly constant. Allow a
                # few pixels of jitter from motion blur / partial occlusion.
                if abs(x1-(x0-vx*dt))<=6+45*dt and abs(x1-x)<48:
                    yield t0,x0,y0
                    break
            else:
                continue
            break


def rim_points(frame):
    """Low-saturation patches for the shared temporal pass in recover.js."""
    b,g,r=cv2.split(frame[149:203,413:552].astype(np.int16))
    mask=(r-b>=12)&(g-b>=6)&(r-g<56)&(r>148)&(g>121)
    points=[]
    for x,y,w,h,n in cv2.connectedComponentsWithStats(np.uint8(mask))[2][1:]:
        if 4<=w<=16 and 3<=h<=16 and 14<=n<=160 and .35<w/h<3 and n>w*h*.28:
            points.append([float(x+413+w/2),float(y+149+h/2),int(n)])
    return points


class Shots:
    def __init__(self):
        self.recent=deque(maxlen=4)
        self.events=[]
        self.observations=[]
        self.cool={}
        self.prev=None
        self.baseline=None

    def step(self,frame,t,tracker):
        if self.prev is None:
            self.prev=frame
            return
        visible=list(balls(frame,self.prev,self.baseline))
        self.observations.append([t,[p for p in visible if p[1]<304],rim_points(frame)])
        self.baseline,self.prev=self.prev,frame
        for x,y,c in visible:
            near=next((j for j,(fx,fy) in enumerate(FLOWERS)
                       if abs(x-fx)<10 and abs(y-fy)<9),None)
            if near is None and not (391<x<569 and 148<y<205):
                continue
            side=int(x>=482)
            # Link descending observations, rejecting static lights and moving displays.
            prev=[(t0,x0,y0) for t0,points in self.recent if .02<t-t0<.21
                  for x0,y0,c0 in points if c0==c and 4<y-y0<49 and abs(x0-x)<34
                  and (y-y0)/(t-t0)>48]
            if near is None and c:
                prev=list(nectar_approach(self.recent,t,x,y,c,prev))
            if not prev:
                continue
            t0,x0,y0=min(prev,key=lambda p:abs(x-p[1])+.25*(y-p[2]))
            vx=(x-x0)/(t-t0)
            if near is None:
                if y<166:
                    continue
                target=448 if side==0 else 516
                landing=x+vx*min(.1,(198-y)*(t-t0)/(y-y0))
                kind=('nectar' if c else 'pollen') if abs(landing-target)<30 else 'miss'
                key=side
                if any(e.get('hive')==side and t-e['t']<.145 and e['impact'][5]==c and
                       ((t0<=e['t'] and abs(x0-e['impact'][0])<18) or abs(x-e['impact'][0])<22)
                       for e in reversed(self.events)):
                    continue
                i=tracker.shooter(t,x,vx,c-1 if c else side)
            else:
                key=('flower',near)
                if t-self.cool.get(key,-1)<.8:
                    continue
                fx,fy=FLOWERS[near]
                point=cv2.perspectiveTransform(np.float32([[[fx,fy+49]]]),H)[0,0]
                dist=np.linalg.norm(tracker.pos-point,axis=1)
                if dist.min()>42 or abs(x-x0)>10:
                    continue
                i=int(dist.argmin())
                kind='flowerN' if c else 'flowerP'
            self.cool[key]=t
            self.events.append(dict(t=t,i=i,k=kind,n=1,source='vision',
                                    impact=[x,y,x0,y0,round(t-t0,3),c]))
            if near is None:
                self.events[-1]['hive']=side
        self.recent.append((t,visible))


def analyze(path,progress=lambda x:None,review=None):
    video=cv2.VideoCapture(str(path))
    if not video.isOpened():
        raise ValueError('无法解码视频，请选择有效的 MP4 文件')
    board=Broadcast()
    tracker=Tracker()
    shots=Shots()
    replay=ReplayData()
    size=[int(video.get(3)),int(video.get(4))]
    fps=video.get(5) or 25
    count=max(1,video.get(7))
    index=0
    last=-1
    t=0
    peaks=[]
    opening=[]
    transform=None
    calibrated=False
    def observe(frame,stamp):
        if transform is not None:
            aligned=cv2.warpAffine(frame,transform,(960,448),flags=cv2.INTER_NEAREST|cv2.WARP_INVERSE_MAP)
            aligned[:106]=frame[:106]
            frame=aligned
        tracker.step(frame,stamp)
        shots.step(frame,stamp,tracker)
        replay.update(frame,stamp,board.bank['digits'])
    try:
        while True:
            ok,f=video.read()
            if not ok:
                break
            t=round(video.get(0)*.001 or index/fps,3)
            index+=1
            if t>1200 or index>90000:
                raise ValueError('请先剪辑为一场 20 分钟内的比赛')
            if index%30==1:
                progress(min(99,int(index/count*100)))
            if t-last<.038:
                continue
            last=t
            frame=board.normalize(f)
            if frame is None:
                continue
            board.update(frame,t)
            if board.valid and board.scores:
                if calibrated:
                    observe(frame,t)
                    continue
                peak=hive_peak(frame)
                if peak is not None:peaks.append(peak)
                opening.append((frame,t))
                if len(opening)>=8 or len(peaks)>=5:
                    transform=field_transform(peaks)
                    calibrated=True
                    for pair in opening:observe(*pair)
                    opening.clear()
    finally:
        video.release()
    if not index:
        raise ValueError('没有可分析的视频帧')
    for pair in opening:observe(*pair)
    result=board.summary()
    result['duration']=round(t+1/fps,2)
    result['supported']=board.valid>=3 and bool(board.scores)
    result['events']=[]
    result['tracks']=[]
    if result['supported']:
        result['tracks']=tracker.history
        crop=board.crop if transform is None else board.crop@np.vstack((transform,[0,0,1]))
        result['scene']=replay.finish(crop,size)
        start=result['start'] or 0
        tele=result['tele'] or t+1
        pause=result['pause'] or tele
        for e in shots.events:
            if start<=e['t']<pause or e['t']>=tele:
                result['events'].append(e)
        if review:
            review(result)
        result['tracks']=refine(result['tracks'],replay.chassis,H)
        result['observations']=shots.observations
        if not review:result['detections']=replay.chassis
    else:
        result.update(teams=['']*4,checks=[None]*8,scores=[],name='',start=None,tele=None,pause=None)
    return result


if __name__=='__main__':
    data=analyze(REFERENCE)
    (ROOT/'sample.json').write_text(json.dumps(data,ensure_ascii=False,separators=(',',':')),encoding='utf8')
    print({k:v for k,v in data.items() if k not in ('tracks','events')})
    print(len(data['events']))
