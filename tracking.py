"""Camera-space refinement of sparse robot tracks, preserving team order."""
import cv2
import numpy as np


def detection_grid():
    # Candidate centers of the ground contact edge, accounting for perspective.
    y,x=np.mgrid[289:422:3,170:782:3]
    inside=(x>369-(y-282)*1.33)&(x<596+(y-282)*1.19)&(x<732)
    x,y=x[inside],y[inside]
    w=np.rint(14+.13*(y-280)).astype(int)
    h=np.rint(1.28*w).astype(int)
    return x,y,w,h


X,Y,W,H=detection_grid()


def hive_peak(frame):
    # Same paired pitched-roof detector as src/vision/geometry.js.
    b,g,r=cv2.split(frame[118:218,350:610].astype(np.int16))
    masks=((r>100)&(r-g>34)&(r-b>18),(b>90)&(b-g>23)&(b-r>28))
    roofs=[]
    for i,mask in enumerate(masks):
        strength=np.zeros((52,131),np.int16)
        for dx in range(-28,29,2):
            col=32+65*i+dx
            row=10+abs(dx)//2
            patch=mask[row-5:row+53,col:col+131]
            strength+=2*patch[5:-1]+(~patch[5:-1]&(patch[4:-2]|patch[6:]))-patch[:-6]
        y,x=np.nonzero(strength>=19)
        scores=strength[y,x]
        top=np.argsort(-scores,kind='stable')[:60]
        roofs.append(np.column_stack((x+32+65*i,y+10,scores))[top])
    peak=None
    best=48
    for l,y,r in roofs[0]:
        for h,v,b in roofs[1]:
            if not 57<=h-l<=86 or abs(y-v)>14:continue
            score=r+b-abs(y-v)*.55-abs(h-l-71)*.45
            if score>best:
                best=score
                peak=(350+(l+h)/2,118+min(y,v))
    return peak


def field_transform(peaks):
    if len(peaks)<3:return None
    x,y=np.sort(np.array(peaks),axis=0)[len(peaks)//2]
    if sum(abs(p[0]-x)<6 for p in peaks)<3:return None
    dx,dy=np.floor([x-481.5,y-153.5])
    if abs(dx)<13 or abs(dx)>64:return None
    if dy>8:dy-=16
    if abs(dy)<8:dy=0
    if abs(dy)>30:return None
    return np.float32([[1,dx/560,dx-180*dx/560],[0,1-dy/272,426*dy/272]])


def chassis(frame):
    # The field mat is gray. Exclude rail, flower stems and perimeter people.
    gray=cv2.cvtColor(frame[236:436],cv2.COLOR_BGR2GRAY)
    dark=np.uint8(gray<99)
    dark[139:148]=0
    for x,y,height in [(279,280,70),(574,320,86),(446,240,50),(635,259,54)]:
        dark[y-236:y-236+height,x-10:x+10]=0
    integral=cv2.integral(dark)
    def density(a,b,l,r):
        a,b=a-236,b-236
        return (integral[b,r]+integral[a,l]-integral[a,r]-integral[b,l])/((b-a)*(r-l))

    coverage=density(Y-H,Y,X-W,X+W)
    below=density(Y,Y+9,X-W,X+W)
    edges=density(Y-H,Y,X-2*W,X-W)+density(Y-H,Y,X+W,X+2*W)
    quality=coverage-.18*below-.14*edges
    detections=[]
    for _ in range(9):
        idx=quality.argmax()
        if quality[idx]<.35:break
        x,y=X[idx],Y[idx]
        detections.append([int(x),int(y),round(float(quality[idx]),2)])
        same=(abs(X-x)<W[idx]*1.92)&(abs(Y-y)<H[idx]*1.18)
        quality[same]=0
    return detections


def refine(tracks,observations,homography):
    if len(tracks)<2 or not observations:
        return tracks
    # Interpolate in image space so a near-wall drive does not artificially
    # slow down. Use the closest compatible visible chassis for each team.
    times=np.array([r[0] for r in tracks])
    ref=cv2.perspectiveTransform(np.float32([r[1:] for r in tracks])*2.4,np.linalg.inv(homography))
    ticks=np.array([r[0] for r in observations])
    points=np.empty((len(ticks),4,2),np.float32)
    for i in range(4):
        for j in range(2):
            points[:,i,j]=np.interp(ticks,times,ref[:,i,j])
    for k,(_,boxes) in enumerate(observations):
        if not boxes:continue
        centers=np.array(boxes)
        distance=np.linalg.norm(points[k,:,None,:]-centers[None,:,:2],axis=2)
        cost=distance+np.maximum(0,.68-centers[:,2])*56
        for _ in range(min(len(boxes),4)):
            i,j=np.unravel_index(cost.argmin(),cost.shape)
            if cost[i,j]>79:break
            # Do not pull a track onto a different car when the nearer
            # chassis is obscured. Downweight large perspective jumps.
            gate=23+.21*(points[k,i,1]-280)
            weight=np.clip((centers[j,2]-.29)*2.6,.1,.94)
            weight*=min(1,(gate/(distance[i,j]+.01))**2)
            points[k,i]+=weight*(centers[j,:2]-points[k,i])
            cost[i,:]=cost[:,j]=1e4
    # Drop single-sample jumps before filtering in both time directions.
    if len(points)>2:
        middle=(points[2:]+points[:-2])*.5
        outliers=np.linalg.norm(points[1:-1]-middle,axis=2)>19
        points[1:-1][outliers]=middle[outliers]
    p=np.pad(points,((1,1),(0,0),(0,0)),mode='edge')
    points=(p[:-2]+p[1:-1]*2+p[2:])/4
    field=cv2.perspectiveTransform(points,homography)/2.4
    field=np.clip(field,4,96).astype(float).round(2)
    return [[r[0],*xy.tolist()] for r,xy in zip(observations,field)]

