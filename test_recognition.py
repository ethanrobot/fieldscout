"""Run python -m unittest from the project directory."""
import unittest
import tempfile
from pathlib import Path
from unittest.mock import patch
import server
from broadcast import Broadcast, REFERENCE
from replay_data import REPLAY_VERSION, floor_balls, ReplayData
from tracking import hive_peak, field_transform
from vision import Shots, Tracker
import cv2
import numpy as np


class BroadcastTest(unittest.TestCase):
    def test_playoff_hive_counters(self):
        path=REFERENCE.parent/'M11.mp4'
        if not path.exists():self.skipTest('M11 recording is optional')
        video=cv2.VideoCapture(str(path))
        board=Broadcast()
        try:
            peaks=[]
            for start,expected in [(0,[0,0]),(66.88,[4,3]),(160,[12,8])]:
                video.set(0,start*1000)
                data=ReplayData()
                for k in range(12):
                    ok,f=video.read()
                    self.assertTrue(ok)
                    if start==0 and k<5:peaks.append(hive_peak(f))
                    data.read_tips(f,k*.04,board.bank['digits'])
                self.assertEqual(data.tips[-1][1:],expected)
            self.assertIsNotNone(field_transform([p for p in peaks if p]))
        finally:
            video.release()

    def test_summary_and_notes_round_trip(self):
        client=server.app.test_client()
        with tempfile.TemporaryDirectory() as tmp,patch.object(server,'DATA',Path(tmp)):
            with client.get('/api/match/sample') as response:
                data=response.get_json()
            data.update(media='sample',notes={'1':'第二次射球\n待复核'},teamEdits={'1':{'2':{'nectar':0,'pollen':5}}})
            key=client.post('/api/save',json=data,headers={'X-FieldScout':'local'}).get_json()['id']
            saved=client.get('/api/match/'+key).get_json()
            for k in ['notes','teamEdits','events','scores']:
                self.assertEqual(saved[k],data[k])

    def test_hive_flash_and_moving_ball(self):
        for color,kind in [((0,235,255),'pollen'),((233,100,29),'nectar')]:
            with self.subTest(kind=kind):
                shots,tracker=Shots(),Tracker()
                hive=np.full((448,960,3),60,np.uint8)
                for pt in [(534,152),(529,170)]:
                    cv2.circle(hive,pt,5,(233,100,29),-1)
                flash=hive.copy()
                flash[120:210,485:557]=255
                frames=[hive,hive,flash,hive,hive]
                for y in [126,140,155,174]:
                    frame=hive.copy()
                    cv2.circle(frame,(513,y),5,color,-1)
                    frames.append(frame)
                for j,frame in enumerate(frames):
                    tracker.step(frame,j*.04)
                    shots.step(frame,j*.04,tracker)
                self.assertEqual([e['k'] for e in shots.events],[kind])

    def test_m11_flash_does_not_create_blue_nectar(self):
        path=REFERENCE.parent/'M11.mp4'
        if not path.exists():
            self.skipTest('M11 recording is optional')
        stream=cv2.VideoCapture(str(path))
        try:
            board,shots,tracker=Broadcast(),Shots(),Tracker()
            stream.set(cv2.CAP_PROP_POS_MSEC,13800)
            while True:
                ok,image=stream.read()
                t=round(stream.get(0)/1000,3)
                if not ok or t>17.2:break
                frame=board.normalize(image)
                if frame is not None:
                    tracker.step(frame,t)
                    shots.step(frame,t,tracker)
        finally:
            stream.release()
        blue=[e for e in shots.events if e['i']>=2]
        self.assertFalse(any(e['impact'][5] for e in blue))
        self.assertTrue(any(16.5<e['t']<16.97 and e['k']=='pollen' for e in blue))

    def test_reference(self):
        reader=Broadcast()
        stream=cv2.VideoCapture(str(REFERENCE))
        try:
            while True:
                ok,frame=stream.read()
                if not ok:
                    break
                reader.update(reader.normalize(frame),stream.get(0)/1000)
        finally:
            stream.release()
        data=reader.summary()
        self.assertEqual(data['name'],'资格赛 Q7')
        self.assertEqual(data['teams'],['19705','19613','19682','19660'])
        self.assertEqual(data['scores'][-1][1:],[96,196])
        self.assertEqual(data['checks'],[True]*8)
        self.assertAlmostEqual(data['pause']-data['start'],30,delta=.3)
        self.assertAlmostEqual(data['tele'],41.4,delta=.3)
        self.assertIn([36,51],[r[1:] for r in data['scores']])

    def test_no_overlay(self):
        reader=Broadcast()
        self.assertIsNone(reader.normalize(np.zeros((720,1280,3),np.uint8)))
        self.assertEqual(reader.summary()['scores'],[])

    def test_floor_cluster_and_washed_out_pollen(self):
        # A dim cap over a small shadow, plus two touching red pieces.
        frame=np.full((448,960,3),163,dtype=np.uint8)
        self.assertEqual(floor_balls(frame),[])
        frame[307:310,450:455]=(229,238,240)
        frame[311:314,450:455]=(105,109,110)
        for center in [(320,400),(325,414)]:
            cv2.circle(frame,center,8,(91,81,181),-1)
        balls=floor_balls(frame)
        self.assertTrue(any(c==0 and abs(x-452)<3 and abs(y-310)<3 for x,y,c in balls))
        self.assertEqual(sum(c==1 for x,y,c in balls),2)

    def test_reference_floor_at_42s(self):
        stream=cv2.VideoCapture(str(REFERENCE))
        try:
            stream.set(cv2.CAP_PROP_POS_MSEC,42000)
            ok,frame=stream.read()
            self.assertTrue(ok)
            balls=floor_balls(frame)
        finally:
            stream.release()
        # Coordinates here are validation labels only. These were previously
        # missed at the far end and in the near-wall cluster.
        for x,y,c in [(482,332,0),(500,301,0),(512,302,0),(524,302,0),
                      (314,401,1),(319,414,1),(354,412,1),(520,283,2),(606,285,2)]:
            with self.subTest(center=(x,y)):
                self.assertTrue(any(k==c and abs(x-u)<5 and abs(y-v)<5 for u,v,k in balls))

    def test_sample_video_and_range(self):
        client=server.app.test_client()
        with client.get('/api/video/sample',headers={'Range':'bytes=10-19'}) as r:
            self.assertEqual(r.status_code,206)
            self.assertEqual(len(r.data),10)
        with client.get('/api/match/sample') as r:
            self.assertEqual(r.get_json()['scores'][-1][1:],[96,196])
        self.assertEqual(client.get('/api/video/unknown').status_code,404)

    def test_replay_measurements(self):
        with server.app.test_client().get('/api/match/sample') as r:
            data=r.get_json()
        scene=data['scene']
        self.assertEqual(scene['version'],REPLAY_VERSION)
        self.assertEqual([r[0] for r in scene['floor']],[r[0] for r in data['tracks']])
        self.assertGreaterEqual(len(min(scene['floor'],key=lambda q:abs(q[0]-42))[1]),22)
        self.assertEqual(scene['size'],[960,448])
        self.assertEqual(scene['tips'][-1][1:],[4,9])
        self.assertEqual([r[1:] for r in scene['tips'] if r[0]<data['tele']][-1],[1,2])
        self.assertGreater(len(scene['floor']),1000)
        self.assertEqual(len(scene['floor']),len(data['tracks']))
        self.assertTrue(all(len(row)==5 for row in data['tracks']))
        colors=set()
        for t,balls in scene['floor']:
            self.assertEqual(len({p[0] for p in balls}),len(balls))
            self.assertTrue(all(0<x<960 and 0<y<448 for _,x,y,_ in balls))
            colors.update(p[3] for p in balls)
        self.assertEqual(colors,{0,1,2})
        self.assertTrue(all(len(e['impact'])==6 for e in data['events']))

