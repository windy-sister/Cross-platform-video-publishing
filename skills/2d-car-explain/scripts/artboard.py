"""由已审项目的分镜导出美术方案及生图任务。不会调用网络，也不假定图像已生成。"""
from pathlib import Path
import json,sys,hashlib
from director import DEFAULT,sample_hashes
from gallery import suggest
from studio import choose,VIEWS
def scene(s,view):
    k=s['kind']
    if s.get('environment'):return s['environment']
    if k in ('reservoir','chambers','damper','differential','gears','engine','awd','electric') or view=='detail':
        return '机械实验台，外围金属纹理，中心干净，背景虚化，不预画机构和管线'
    if view=='top':return '垂直俯拍平整地面，真实沥青颗粒，参照线与车辆同尺度，不出现地平线'
    if view=='side':return '水平侧拍路面，车道沿画面水平方向延伸，地平线平直，前景路面可循环，远景有纵深'
    if view=='underside':return '检修工位的暗部环境，周围检修灯，留出仰视底盘位置'
    if view in ('front','rear'):return '对称平视的测试场，水平地面，左右保留等量空间'
    if view=='high':return '斜俯拍的空旷场地，保留尺度参照、道路边界与纵深'
    if k in ('hero','cutaway'):return '符合本期用车情境的开阔停驻空间，地面可接触，明暗有层次'
    return '与主题相符的低反差材质背景，为图解和读数保留干净区域'

def tasks(plan,root):
    art=plan.get('art',{})
    common='，'.join(filter(None,[art.get('look'),art.get('lighting'),art.get('texture')]))
    groups=plan.get('vehicles',{})
    result={'美术':art,'色板':{**DEFAULT,**art.get('palette',{})},'空景':[],'车图':[],'镜头':[]}
    for i,s in enumerate(plan['shots'],1):
        k=s['kind'];code=choose(s)
        if code not in VIEWS:raise ValueError(f'第 {i} 镜请核对 view 机位')
        car=k in ('drive','hero','wind','overhead','cutaway')
        if car and code=='detail':raise ValueError('局部特写请用独立部件层，整车需完整机位')
        if (k in ('drive','wind') and code!='side') or (k=='overhead' and code!='top'):raise ValueError(f'第 {i} 镜机位与动作不符')
        view=s.get('car_view') or VIEWS[code][0]
        if car and view in VIEWS and view!=code:raise ValueError('车图记录机位不符')
        mode=s.get('background_mode',art.get('background_mode','ai'))
        if mode not in ('ai','licensed','diagram','studio') or car and mode in ('studio','diagram'):raise ValueError(f'第 {i} 镜请确认背景与车层适配')
        purpose=s.get('purpose',s['title'])
        result['镜头'].append({'镜号':i,'标题':s['title'],'解释目标':purpose,'固定参照':s.get('fixed'),'变化':s.get('action',k),'排版':s.get('typography',s.get('align')),'转场':s.get('transition','cut'),'承接对象':s.get('next_subject',s.get('carry')),'背景方式':mode,'背景依据':s.get('background_source'),'建议机位':code if car else '按部件或图解构图','依据':VIEWS[code][1] if car else purpose,'透视层':'同机位结构、证据与灰度遮罩分别准备' if k=='cutaway' else None})
        result['镜头'][-1]['选镜参考']=suggest(s)
        if mode=='ai':
            desc=scene(s,code);space=s.get('space','中部保留主体范围，文字区低反差')
            result['空景'].append({'镜号':i,'提示词':'。'.join(filter(None,[common,'竖幅 9:16',desc,space,'无车、无文字、无标志，无预画主体或主体投影。']))})
        if not car:continue
        v=groups.get(s.get('vehicle','main'),{})
        if not all(v.get(k) for k in ('model','paint','rims','lamps','trim','source','reference')) or not view:
            raise ValueError(f'第 {i} 镜缺少车型特征、目标机位或实拍来源')
        ref=root/v['reference']
        if hashlib.sha256(ref.read_bytes()).digest() in sample_hashes():raise ValueError('历史样片不能当作新题实拍参考')
        item={'镜号':i,'实拍文件':v['reference'],'SHA256':hashlib.sha256(ref.read_bytes()).hexdigest(),'来源':v['source'],'机位':view,'view':code,
              '提示词':f'以实际附上的同款第三方实拍核对车型，重新绘制完整单车。{v["model"]}，{v["trim"]}，{v["paint"]}，{v["rims"]}，{v["lamps"]}。{view}。{VIEWS[code][0] if view!=VIEWS[code][0] else ""} {common}。四周留边，保留轮胎接地点，透明背景，禁止原照抠车、裁剪、拼图、文字和背景。可见牌面为3Q智能。'}
        result['车图'].append(item)
    if plan.get('cover'):
        from cover import directions
        result['封面任务']=dict(lines=plan['cover']['lines'],editions=directions(plan['cover']))
    return result
if __name__=='__main__':
    p=Path(sys.argv[1]);data=tasks(json.loads(p.read_text(encoding='utf-8-sig')),p.parent)
    with Path(sys.argv[2]).open('x',encoding='utf8') as out:json.dump(data,out,ensure_ascii=False,indent=2)

