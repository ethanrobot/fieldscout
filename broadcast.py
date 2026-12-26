"""Reader for the FTC BIOBUZZ broadcast overlay. Coordinates in the Q7 reference frame."""
from collections import Counter
from pathlib import Path
import cv2
import numpy as np

ROOT = Path(__file__).resolve().parent
REFERENCE = ROOT / 'video_1220/Q7.mp4'
TEAM_BOXES = [(294,46), (294,79), (614,46), (614,79)]


def glyphs(gray, dark=True, height=8):
    mask = np.uint8(gray < 128 if dark else gray > 149)
    boxes = cv2.connectedComponentsWithStats(mask)[2][1:]
    result = []
    for x,y,w,h,size in sorted(boxes, key=lambda b:b[0]):
        if h < height or w > h or w < h * .23:
            continue
        tile = cv2.resize(mask[y:y+h,x:x+w]*255, (18,28), interpolation=cv2.INTER_LINEAR)
        result.append(tile.astype('float32') / 255)
    return result


def calibrate():
    """Use only glyphs, separator and phase icons from the reference broadcast."""
    video = cv2.VideoCapture(str(REFERENCE))
    if not video.isOpened():
        raise ValueError('找不到 Q7 校准录像')
    frames = []
    while len(frames) < 46:
        ok,frame = video.read()
        if not ok:
            raise ValueError('校准录像不完整')
        if video.get(0) >= len(frames)*1000:
            frames.append(cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY))
    video.release()
    # Last seconds digit counts down from 9 to 0.
    digits = [glyphs(frames[14-i][53:89,495:520],height=20)[0] for i in range(10)]
    team = [list(digits)]
    for (x,y),number in zip(TEAM_BOXES,['19705','19613','19682','19660']):
        for g,ch in zip(glyphs(frames[0][y:y+20,x:x+51]),number):
            sample=list(digits)
            sample[int(ch)] = g
            team.append(sample)
    return dict(digits=np.array(digits), team=np.array(team), sep=frames[0][7:24,655:674],
                phases=np.array([frames[i][32:54,468:493] for i in [0,10,37,45]]))


def read_number(gray, bank, dark=True, height=8):
    chars = []
    for g in glyphs(gray,dark,height):
        error = np.abs(bank-g).mean(axis=(-2,-1))
        if bank.ndim==4:
            error=error.min(0)
            # At small team-label sizes, compression can make 3 and 8
            # nearly identical. Only 3 has a wide gap on the left.
            if error.argmin()==8 and error[3]-error[8]<.085 and g[9:20,:4].mean()<.18:
                error[8]=1
        if error.min() > .29:
            return None
        chars.append(str(error.argmin()))
    return int(''.join(chars)) if chars else None


class Broadcast:
    def __init__(self):
        with np.load(ROOT/'glyphs.npz') as data:
            self.bank = dict(data)
        self.teams = [Counter() for _ in TEAM_BOXES]
        self.match = Counter()
        self.scores = []
        self.pending = [None,None]
        self.phase = {}
        self.votes = [Counter() for _ in range(8)]
        self.crop = None
        self.valid = 0

    @staticmethod
    def bounds(frame):
        # Locate the red and blue bands, also allowing letterboxed 16:9 streams.
        h,w = frame.shape[:2]
        b,g,r = cv2.split(cv2.resize(frame,(960,448))[:190])
        red = (r>90)&(g<80)&(b<90)
        blue = (b>90)&(r<70)&(g>46)
        rows = np.where((red[:,:440].sum(1)>155)&(blue[:,520:].sum(1)>155))[0]
        if len(rows)<22:
            return None
        left=np.where(red[rows,:400].mean(0)>.45)[0]
        right=np.where(blue[rows,560:].mean(0)>.45)[0]+560
        if not len(left) or not len(right) or right[-1]-left[0]<490:
            return None
        x0,x1=int(left[0]),int(right[-1])+1
        if x0<=4 and x1>=956:
            x0,x1=0,960
        scale=(x1-x0)/788
        # Limit the search to the scoreboard, not blue shirts underneath.
        end = next((int(a) for a,b in zip(rows,rows[1:]) if b-a>4),int(rows[-1]))
        sy=(end-int(rows[0])+1)/75
        if not .45<sy<1.3:
            return None
        return np.float32([[w/960*scale,0,w/960*(x0-86*scale)],
                           [0,h/448*sy,h/448*(rows[0]-31*sy)]])

    def normalize(self,frame):
        if self.crop is None:
            self.crop=self.bounds(frame)
            if self.crop is None:
                return None
            if frame.shape[:2]==(448,960) and np.max(np.abs(self.crop-[[1,0,0],[0,1,0]]))<3:
                self.crop=np.float32([[1,0,0],[0,1,0]])
        return cv2.warpAffine(frame,self.crop,(960,448),flags=cv2.INTER_LINEAR|cv2.WARP_INVERSE_MAP)

    def update(self,frame,t):
        g=cv2.cvtColor(frame[:106],cv2.COLOR_BGR2GRAY)
        if g[33:102,439:521].mean()<165 or g[41:100,273:346].mean()<149:
            if not self.valid:
                self.crop=None
            return
        self.valid+=1
        if self.valid%10==1:
            for counter,(x,y) in zip(self.teams,TEAM_BOXES):
                n=read_number(g[y:y+20,x:x+51],self.bank['team'])
                if n and 100<=n<=99999:
                    counter[n]+=1
            response=cv2.matchTemplate(g[7:24,626:699],self.bank['sep'],cv2.TM_CCOEFF_NORMED)
            if response.max()>.68:
                x=int(response.argmax())+626
                n=read_number(g[7:24,x-26:x],self.bank['digits'],False,10)
                if n and n<=999:
                    self.match[n]+=1
        phase=int(np.abs(self.bank['phases'].astype(float)-g[32:54,468:493]).mean((1,2)).argmin())
        if phase:
            self.phase.setdefault(phase,t)
        if phase==3:
            for j,x in enumerate([124,143,839,857]):
                for row,y in enumerate([63,84]):
                    check=g[y-8:y+8,x-9:x+9]
                    if check.mean()>146:
                        self.votes[row*4+j][bool((check<100).sum()>13)]+=1
        for i,x in enumerate([393,568]):
            n=read_number(g[65:102,x-42:x+42],self.bank['digits'],False,19)
            if n is None or n>999:
                self.pending[i]=None
                continue
            if not self.pending[i] or self.pending[i][0]!=n:
                self.pending[i]=(n,t)
                continue
            prev=self.scores[-1][1:] if self.scores else [None,None]
            if prev[i]!=n:
                prev[i]=n
                when=self.pending[i][1]
                if self.scores and when==self.scores[-1][0]:
                    self.scores.pop()
                self.scores.append([when,*prev])

    def summary(self):
        def top(c,default=None):
            return c.most_common(1)[0][0] if c else default
        q=top(self.match)
        return dict(name=f'资格赛 Q{q}' if q else '', teams=[str(top(c,'')) for c in self.teams],
                    scores=self.scores, start=self.phase.get(1), pause=self.phase.get(2),
                    tele=self.phase.get(3), checks=[top(c) for c in self.votes])


if __name__=='__main__':
    np.savez_compressed(ROOT/'glyphs.npz',**calibrate())
