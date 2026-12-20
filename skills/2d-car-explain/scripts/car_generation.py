"""查验本期整车图的参考输入、生成原图、透明车层与机位映射。只读。"""
import hashlib,json,sys
from pathlib import Path
from PIL import Image
from provenance import scaled_copy, validate_series
import numpy as np

def require(ok,message):
    if not ok:raise ValueError(message)

def field(data,name):
    value=data.get(name)
    require(isinstance(value,str) and value.strip(),f'缺少 {name}，先按镜头机位独立生成整车并留档')
    return value.strip()

def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def picture(path,expected):
    from director import sample_hashes
    actual=digest(path)
    require(bytes.fromhex(actual) not in sample_hashes(),'历史样片只供观察，整车参考请用同款第三方实拍')
    require(actual==expected.lower(),f'{path.name} 与记录的 SHA256 不符')
    with Image.open(path) as im:return im.convert('RGBA')

def copied(source,output):
    """在不透明区找多条高信息量的原样像素，识别直接裁切或只改 alpha 的抠图。"""
    ref=source.convert('RGB').tobytes()
    rgba=np.asarray(output)
    tested=matched=0
    for y in np.linspace(0,output.height-1,min(35,output.height),dtype=int):
        row=rgba[y]
        starts=np.flatnonzero(np.diff(np.r_[False,row[:,3]>240,False])).reshape(-1,2)
        for a,b in sorted(starts,key=lambda s:s[0]-s[1]):
            if b-a<12:break
            x=(a+b)//2
            band=row[x-6:x+6,:3]
            if np.ptp(band.astype(int),axis=0).max()<9:continue
            tested+=1
            matched+=int(band.tobytes() in ref)
            break
    return matched>=3 and matched>=tested*.45

def verify(plan,root):
    views={};done=set()
    for i,shot in enumerate(plan.get('shots',[]),1):
        if shot.get('kind')!='hero' and 'car' not in shot:continue
        try:
            car=root/field(shot,'car')
            view=field(shot,'car_view')
            record=root/field(shot,'car_record')
            key=(car,view,record)
            if key in done:continue
            data=json.loads(record.read_text(encoding='utf-8-sig'))
            require(data.get('method')=='image_to_image','必须传入同款实拍进行图生图，禁止裁剪或抠取参考图')
            for k in ('model','source','tool','generation_id','prompt'):field(data,k)
            require(view==field(data,'view') and view in data['prompt'],'镜头机位、生成记录与提示词不一致')
            ref=picture(root/field(data,'reference'),field(data,'reference_sha256'))
            raw=picture(root/field(data,'generated'),field(data,'generated_sha256'))
            layer=picture(car,field(data,'car_sha256'))
            require(layer.getchannel('A').getextrema()==(0,255),'整车层需有透明背景和不透明车身')
            seen=set()
            for im in (raw,layer):
                sig=hashlib.sha256(im.convert('RGB').tobytes()).digest()
                require(views.setdefault(sig,view)==view,'同一车图不可代替不同机位，请按新角度重新生成')
                if sig in seen:continue
                seen.add(sig)
                require(im.convert('RGB').tobytes()!=ref.convert('RGB').tobytes() and not copied(ref,im) and not scaled_copy(ref,im),'检测到参考原图或直接裁剪、抠取的像素，请按目标机位重新生图')
            done.add(key)
        except (OSError,ValueError,TypeError,AttributeError) as exc:
            raise ValueError(f'第 {i} 镜车图检查失败，{exc}') from exc
    validate_series(plan,root)
    return len(done)

if __name__=='__main__':
    p=Path(sys.argv[1]).resolve()
    count=verify(json.loads(p.read_text(encoding='utf-8-sig')),p.parent)
    print(f'已核对 {count} 组整车图记录。仍需对照实图与生成回执确认车型、角度和来源。')

