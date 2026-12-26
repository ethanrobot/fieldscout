"""Replay measurements in the same normalized camera frame used for scoring."""
import cv2
import numpy as np

from collections import Counter
from broadcast import read_number
from tracking import chassis


# Coordinates are relative to the calibrated 960 x 448 broadcast image.
LEFT, TOP = 144, 272
REPLAY_VERSION = 2


def diameter(y, color):
    return (5.35 + (y-280)*.058) * (1.21 if color else 1)


def in_play(x, y, color):
    if y < 278 or y > 424:
        return False
    d = (y + diameter(y, color)*.37 - 274)/152
    # The small side loading pockets extend outside the floor trapezoid.
    if not (357-206*d+2 <= x <= 611+198*d-2):
        return (color==1 and 286<=x<=306 or color==2 and 658<=x<=678) and 310<=y<=326
    # Mask posts, side tape and the near wall reflections.
    if any(abs(x-u)<w and y<v for u,v,w in
           [(279,346,9),(574,411,11),(446,285,6),(636,310,7)]):
        return False
    if color==2 and (y>344 and abs(x-(657+.77*(y-348)))<6 and y<382):
        return False
    return True


def centers(mask, x, y, w, h, size):
    if max(w,h) < 1.46*size:
        yield x+(w-1)*.5, y+(h-1)*.5
        return
    # A cluster may be diagonal or touch the field rail. Find separate
    # inscribed cores rather than estimating the count from its width.
    patch=cv2.copyMakeBorder(mask[y:y+h,x:x+w],1,1,1,1,cv2.BORDER_CONSTANT,value=0)
    dist=cv2.distanceTransform(patch,cv2.DIST_L2,5)
    radius=max(2,round(.8*size))
    limit=max(1.5,.19*size,dist.max()*.57)
    for _ in range(9):
        _,peak,_,(u,v)=cv2.minMaxLoc(dist)
        if peak<limit:
            break
        yield x+u-1,y+v-1
        cv2.circle(dist,(u,v),radius,0,-1)


def floor_balls(frame):
    """Locate high-chroma pieces and small, washed-out pollen independently."""
    roi=frame[TOP:431,LEFT:818]
    hsv=cv2.cvtColor(roi,cv2.COLOR_BGR2HSV)
    b,g,_=cv2.split(roi)
    masks=[
        cv2.inRange(hsv,(13,32,98),(39,255,255)) & cv2.inRange(cv2.subtract(g,b),12,255),
        cv2.inRange(hsv,(161,65,91),(179,255,255)) | cv2.inRange(hsv,(0,88,111),(7,255,255)),
        cv2.inRange(hsv,(98,67,69),(130,255,255)) & cv2.inRange(cv2.subtract(b,g),24,255)
    ]
    found=[]
    # Bright team plates on a dark chassis share the hue of game pieces.
    # Test a ring of surrounding mat before accepting interior detections.
    dark=cv2.inRange(g,0,88)
    context=[cv2.blur(dark,(s,s)) for s in (17,27,39)]
    def on_mat(u,v,d):
        if v+TOP<=286 or v+TOP>396:
            return True
        return context[0 if d<8.5 else 1 if d<12 else 2][v,u]<135

    for color,mask in enumerate(masks):
        # Do not close the gaps between the tiny pieces on the far side.
        contours=cv2.findContours(mask,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)[0]
        for contour in contours:
            x,y,w,h=cv2.boundingRect(contour)
            d=diameter(TOP+y+.5*h,color)
            if min(w,h)<.29*d or w>5.7*d or h>3.3*d or max(w,h)<.49*d:
                continue
            if w*h<(.12 if color and d<8 else .21)*d*d or cv2.contourArea(contour)<.17*w*h:
                continue
            if color==0 and h>1.85*d and w>1.36*d:
                continue
            if color and (h>2.7*d or w>2.8*d or h<.35*d and w>1.25*d):
                continue
            for u,v in centers(mask,x,y,w,h,d):
                px,py=round(u)+LEFT,round(v)+TOP
                if not in_play(px,py,color):
                    continue
                a=max(2,round(.54*d))
                l,k=round(u),round(v)
                if not on_mat(l,k,d) and not (310<=py<=326 and (px<=300 or px>=664)):
                    continue
                block=mask[k-a:k+a+1,l-a:l+a+1]
                core=hsv[k-a:k+a+1,l-a:l+a+1][block>0]
                if len(core)<(.095 if color and d<8 else .19)*d*d:
                    continue
                sat,light=core[:,1].max(),core[:,2].max()
                if color==0:
                    if sat<51 or light<172 and not (376<=py<=390 and light>=118):
                        continue
                    if 300<=py<376 and light<199 or py>390 and light<185:
                        continue
                elif sat<(76 if d<8 else 93) or light<(133 if color==1 else 104):
                    continue
                if px>660 and 310<=py<=326 and color==2 and any(X>660 and 310<=Y<=326 and C==2 for X,Y,C in found):
                    continue
                if color==2 and px>660 and 310<=py<=326 and w>1.6*d:
                    px=round(x+w*.25)+LEFT
                found.append((px,py,color))

    # Compression can erase almost all chroma of distant pollen. A bright,
    # slightly warm cap with a darker lower edge is still present in luma.
    warm=cv2.inRange(cv2.cvtColor(roi,cv2.COLOR_BGR2GRAY),203,255)
    for contour in cv2.findContours(warm,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)[0]:
        x,y,w,h=cv2.boundingRect(contour)
        d=diameter(y+TOP,0)
        if not (.38*d<=w<=1.35*d and .21*d<=h<=d and w>=h*.85):
            continue
        u,v=round(x+(w-1)*.5),round(y+(h-1)*.5+.18*d)
        px,py=u+LEFT,v+TOP
        if not in_play(px,py,0) or not on_mat(u,v,d) or any((px-X)**2+(py-Y)**2<(.72*d)**2 for X,Y,_ in found):
            continue
        patch=roi[y:y+h,x:x+w][warm[y:y+h,x:x+w]>0]
        if len(patch)<max(4,.095*d*d) or patch.max()<219:
            continue
        blue,green,red=patch.mean(0)
        if green-blue<(-6 if py<318 else 4) or red-blue<(0 if py<318 else 4):
            continue
        a=max(1,round(.32*d))
        light=g[y:y+h,x:x+w]
        shade=g[y+h+1:y+h+1+a,u-a:u+a+1]
        if not shade.size or light.mean()<shade.mean()+34:
            continue
        found.append((px,py,0))
    return found


class ReplayData:
    def __init__(self):
        self.floor = []
        self.chassis = []
        self.tips = []
        self.tip_candidates = [None,None]
        self.next_id = 0
        self.moving = {}

    def update(self, frame, t, digits):
        if self.floor and t-self.floor[-1][0] < .075:
            return
        self.read_tips(frame,t,digits)
        self.chassis.append((t,chassis(frame)))
        # Keep IDs through intermittent loss. Prefer a nearby track seen
        # last frame to reusing an older one in the same cluster.
        found = floor_balls(frame)
        self.moving = {j:p for j,p in self.moving.items() if t-p[3]<.265}
        edges = []
        for k,(x,y,c) in enumerate(found):
            for j,(last_x,last_y,old_c,stamp) in self.moving.items():
                if c != old_c:
                    continue
                dist = (x-last_x)**2+(y-last_y)**2
                if dist < (4+min(13,100*(t-stamp)))**2:
                    edges.append((dist+80*(t-stamp),k,j))
        assigned,used = {},set()
        for _,k,j in sorted(edges):
            if k not in assigned and j not in used:
                assigned[k]=j
                used.add(j)
        points=[]
        for k,(x,y,c) in enumerate(found):
            j=assigned.get(k)
            if j is None:
                j=self.next_id
                self.next_id+=1
            self.moving[j]=(x,y,c,t)
            points.append([j,x,y,c])
        self.floor.append([t,points])

    def read_tips(self,frame,t,digits):
        gray = cv2.cvtColor(frame[63:83],cv2.COLOR_BGR2GRAY)
        counts = list(self.tips[-1][1:]) if self.tips else [None,None]
        changed = False
        for side,start in enumerate((117,728)):
            # Detect the moving white counter by its upper/lower margins.
            strip=gray[:,start:start+125]
            white=strip[[0,1,2,17,18,19]].mean(axis=0)>157
            bounds=np.flatnonzero(np.diff(np.r_[False,white,False]))
            n=None
            for left,right in bounds.reshape(-1,2):
                if 22<=right-left<=36:
                    tile=strip[:,left+1:right-1]
                    if tile.mean()>152:
                        n=read_number(tile,digits,height=10)
                        if n is not None and n<=40:break
            if n is None or n>40 or n==counts[side] or (counts[side] is not None and n<counts[side]):
                self.tip_candidates[side]=None
                continue
            candidate=self.tip_candidates[side]
            if not candidate or n!=candidate[0] or t-candidate[2]>.35:
                self.tip_candidates[side]=(n,t,t)
                continue
            self.tip_candidates[side]=(n,candidate[1],t)
            if t-candidate[1] >= (.18 if counts[side] is None or n==counts[side]+1 else .65):
                counts[side]=n
                changed=True
        if changed:
            self.tips.append([round(t-.18,3) if t>.18 else 0,*counts])

    def finish(self, crop, size):
        # Suppress isolated color noise. The original pixel centers are kept
        # for camera overlays, and projected onto the floor by the web client.
        lengths=Counter(p[0] for _,points in self.floor for p in points)
        last={}
        for i,(t,points) in enumerate(self.floor):
            points[:]=[p for p in points if lengths[p[0]]>=2]
            for j,x,y,c in points:
                if j in last:
                    k,u,v=last[j]
                    gap=t-self.floor[k][0]
                    # Bridge one or two missed samples only when both ends
                    # agree in position. Do not extrapolate disappearing balls.
                    if 1<i-k<=3 and gap<.265 and (x-u)**2+(y-v)**2<(.8*diameter(y,c))**2:
                        for stamp,missing in self.floor[k+1:i]:
                            a=(stamp-self.floor[k][0])/gap
                            px,py=round(u+(x-u)*a),round(v+(y-v)*a)
                            if not any((X-px)**2+(Y-py)**2<(.55*diameter(py,c))**2 for _,X,Y,_ in missing):
                                missing.append([j,px,py,c])
                last[j]=(i,x,y)
        return dict(version=REPLAY_VERSION,floor=self.floor,tips=self.tips,crop=crop.tolist(),size=size)

