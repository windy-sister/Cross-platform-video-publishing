"""导出指定绝对帧和转场前中后取样。逐帧采用正式渲染路径，无需先编码。"""
import argparse,json
from pathlib import Path
from render import check_plan
from motion import scene_frame
from PIL import Image,ImageDraw
from layout import font

def extract(path,out,frames=()):
    plan=json.loads(path.read_text(encoding='utf-8-sig'))
    total,subs,engine=check_plan(plan,path.parent)
    if engine!='scenes':raise ValueError('仅用于本期 scenes')
    selection=set(frames)
    if not selection:
        start=0
        for shot in plan['shots']:
            n=shot['frames']
            selection.update([start,start+n//2,start+n-1])
            if shot.get('transition','cut')!='cut':
                w=shot.get('transition_frames',10)
                selection.update([start-w//2,start+w-w//2-1])
            selection.update(start+v for v in shot.get('beats',shot.get('drive',[])))
            start+=n
    if not all(0<=f<total for f in selection):raise ValueError('帧号超出全片范围，采用零基绝对帧')
    out.mkdir(parents=True,exist_ok=False)
    start=0
    for i,s in enumerate(plan['shots']):
        for f in sorted(selection):
            if start<=f<start+s['frames']:
                im=scene_frame(plan,path.parent,subs,i,start,f-start)
                im.save(out/f'{f:06d}.png')
        start+=s['frames']
    ordered=sorted(selection)
    for j in range(0,len(ordered),12):
        batch=ordered[j:j+12]
        grid=Image.new('RGB',(min(4,len(batch))*288,552*((len(batch)+3)//4)),'#F4F4EE')
        d=ImageDraw.Draw(grid)
        for k,f in enumerate(batch):
            x=k%4*288;y=k//4*552
            with Image.open(out/f'{f:06d}.png') as im:grid.paste(im.resize((288,512),Image.Resampling.LANCZOS),(x,y))
            d.text((x+12,y+517),f'{f:06}  /  {f/24:.3f} s',font=font(22,True),fill='#173E40')
        grid.save(out/f'overview-{j//12+1}.jpg',quality=92)
if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('plan',type=Path);p.add_argument('folder',type=Path)
    p.add_argument('--frames',type=int,nargs='+',default=[])
    a=p.parse_args();extract(a.plan,a.folder,a.frames)

