"""图生图核验。高相关区域仅表示需要回看参考输入，不做车型或来源认证。"""
import numpy as np
from PIL import Image
import hashlib,json
from pathlib import Path

def scaled_copy(source,layer):
    import cv2 as cv
    def prep(pic):
        a=np.asarray(pic)
        k=min(1,1400/max(pic.size))
        if k<1:a=cv.resize(a,None,fx=k,fy=k,interpolation=cv.INTER_AREA)
        return cv.cvtColor(a,cv.COLOR_RGBA2GRAY),a[:,:,3]
    src,_=prep(source);out,alpha=prep(layer)
    area=cv.erode((alpha>230).astype('uint8'),np.ones((5,5),'uint8'))
    if area.sum()<128:return False
    feature=cv.SIFT_create(nfeatures=1800,contrastThreshold=.025)
    p,x=feature.detectAndCompute(src,None)
    q,y=feature.detectAndCompute(out,area)
    if x is not None and y is not None and len(x)>1:
        pairs=[a for a,b in cv.BFMatcher().knnMatch(y,x,k=2) if a.distance<.74*b.distance]
        if len(pairs)>=6:
            before=np.float32([p[t.trainIdx].pt for t in pairs])
            after=np.float32([q[t.queryIdx].pt for t in pairs])
            matrix,inliers=cv.estimateAffine2D(before,after,ransacReprojThreshold=2)
            if matrix is not None and inliers.sum()>=6:
                w,h=out.shape[::-1]
                warped=cv.warpAffine(src,matrix,(w,h))
                good=(cv.warpAffine(np.ones_like(src),matrix,(w,h))!=0)&(area>0)
                if good.sum()>.45*area.sum():
                    a=cv.GaussianBlur(warped,(5,5),1)[good];b=cv.GaussianBlur(out,(5,5),1)[good]
                    if min(a.std(),b.std())>2 and np.corrcoef(a,b)[0,1]>.962:return True
    # 低纹理/小图的补查。对完全不透明的内部区域做多尺度模板匹配。
    y,x=np.where(area)
    sub=out[y.min():y.max()+1,x.min():x.max()+1]
    mask=area[y.min():y.max()+1,x.min():x.max()+1]
    if sub.std()<4:return False
    scale=min(1,360/max(src.shape),256/max(sub.shape))
    base=cv.resize(src,None,fx=scale,fy=scale,interpolation=cv.INTER_AREA)
    sh,sw=sub.shape
    if min(sh,sw)*scale<6:return False
    scales=np.arange(max(10,round(sw*scale*.3)),min(base.shape[1],round(sw*scale*3.5))+1,max(1,round(sw*scale*.018)))
    for width in scales:
        height=round(width*sh/sw)
        if height>base.shape[0] or height<9:continue
        target=cv.resize(sub,(int(width),height),interpolation=cv.INTER_AREA)
        m=cv.resize(mask,(int(width),height),interpolation=cv.INTER_NEAREST)
        if m.sum()<90 or target[m>0].std()<3:continue
        score=cv.matchTemplate(base,target,cv.TM_CCOEFF_NORMED,mask=m)
        if np.any((score>.90)&(score<=1.001)):return True
    return False

def validate_series(plan,root):
    groups={};claims={}
    for i,s in enumerate(plan['shots'],1):
        if 'car' not in s:continue
        data=json.loads((root/s['car_record']).read_text(encoding='utf-8-sig'))
        key=s.get('vehicle','main')
        group=groups.setdefault(key,[])
        group.append((i,data))
        sig=data['car_sha256'].lower()
        if claims.setdefault(sig,key)!=key:raise ValueError('同图不得代表不同车型')
        master=plan.get('vehicles',{}).get(key)
        if master:
            for prop in ('model','paint','rims','trim','lamps'):
                if not master.get(prop) or data.get(prop)!=master[prop]:
                    raise ValueError(f'第 {i} 镜 {prop} 与本期车辆档案不一致')
        if 'receipt' in data:
            p=root/data['receipt']
            if not p.is_file() or hashlib.sha256(p.read_bytes()).hexdigest()!=data.get('receipt_sha256','').lower():
                raise ValueError('生成回执缺失或哈希不符')
    for key,entries in groups.items():
        if len({x['model'] for i,x in entries})>1:raise ValueError('同一 vehicle 车型年款配置冲突，多车请分别命名')
        if len({x['view'] for i,x in entries})>1:
            for prop in ['paint','rims','trim','lamps']:
                values={x.get(prop,'') for i,x in entries}
                if len(values)!=1 or not next(iter(values)):
                    raise ValueError(f'{key} 多机位须核对一致的 {prop}')
    return groups

def review(plan,root,out):
    """按车型输出各个机位的实拍、图生图结果、车层对照表，保留回执路径供人检查。"""
    from PIL import ImageDraw,ImageOps
    from layout import font
    groups=validate_series(plan,root)
    out.mkdir(parents=True,exist_ok=False)
    for g,(key,rows) in enumerate(groups.items()):
        for a in range(0,len(rows),8):
            chunk=rows[a:a+8]
            board=Image.new('RGB',(1380,70+330*len(chunk)),'#112a35')
            draw=ImageDraw.Draw(board)
            for j,label in enumerate(('实际参考输入','工具原始输出','合成车层')):
                draw.text((25+j*460,16),label,font=font(27),fill='#91e8dc')
            for k,(i,data) in enumerate(chunk):
                y=70+k*330
                draw.text((24,y),f'{i}  {key}   {data["model"]}   {data["view"]}',font=font(23),fill='white')
                for j,name in enumerate((data['reference'],data['generated'],plan['shots'][i-1]['car'])):
                    with Image.open(root/name) as img:im=ImageOps.contain(img.convert('RGBA'),(443,266))
                    board.paste(im,(230+460*j-im.width//2,y+176-im.height//2),im)
            board.save(out/f'vehicle-{g+1}-{a//8+1}.png')

if __name__=='__main__':
    import sys
    from car_generation import verify
    path=Path(sys.argv[1])
    data=json.loads(path.read_text(encoding='utf-8-sig'))
    verify(data,path.parent)
    review(data,path.parent,Path(sys.argv[2]))

