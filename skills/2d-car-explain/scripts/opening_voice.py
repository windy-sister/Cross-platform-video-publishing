"""036 开场表演。每个标记按实际干声给出起点秒、终点秒、作用、可选重音位置比例。
只调整开场，输出与输入长度相同。不要把示例秒数套在别的句子上。
"""
import numpy as np
# peak pitch lift (semitones), gain dB, duration emphasis
ROLES = {'name':(1.15,.65,.04),'action':(2.08,1.7,.105),
         'place':(-.55,-1.65,-.04),'question':(2.65,1.55,.145),
         'result':(1.88,1.75,.115),'bridge':(.10,-.7,-.025)}

def shape(x,rate,marks):
    """x: mono float array. Output timing is anchored at clause boundaries."""
    if not marks:return x.copy()
    import parselmouth as pm
    from parselmouth.praat import call
    out=x.copy()
    active=round(marks[-1][1]*rate)
    if not 0<active<=len(x):raise ValueError('开场超出干声范围')
    end=min(len(x),active+round(.08*rate))
    y=np.ascontiguousarray(x[:end],dtype=float)
    obj=call(pm.Sound(y,sampling_frequency=rate),'To Manipulation',.005,74,410)
    tier=call(obj,'Extract pitch tier')
    freq=call(obj,'Extract pitch tier')
    call(freq,'Remove points between',0,end/rate)
    dt=call(obj,'Extract duration tier')
    times=[0.];semitones=[0.];gain=[0.];speed=[1.]
    last=0
    for mark in marks:
        s,e,role=mark[:3]
        assert s>=last and e-s>=.16 and e<=end/rate+.0001
        center=mark[3] if len(mark)>3 else .55
        assert .15<=center<=.85
        p,g,d=ROLES[role]
        # Compensated pace within each semantic span. No tempo drift.
        frac=np.array([0.,center*.55,center,center+.53*(1-center),1.])
        envelope=np.array([0.,.47,1.,.56,0.])
        delta=np.array([0.,-1.,1.,.4,0.])
        weights=(frac[2:]-frac[:-2])*.5
        delta[1]=-np.dot(weights[1:],delta[2:4])/weights[0]
        delta/=max(1,abs(delta).max())
        for at,weight,move in zip(s+frac*(e-s),envelope,delta):
            if at<=times[-1]+1e-7:continue
            times.append(float(at));semitones.append(float(p*weight));gain.append(float(g*weight));speed.append(1+d*move)
        last=e
    for t,k in zip(times,speed):
        call(dt,'Add point',min(t,end/rate),k)
    call([dt,obj],'Replace duration tier')
    for n in range(1,call(tier,'Get number of points')+1):
        t=call(tier,'Get time from index',n)
        f=call(tier,'Get value at index',n)
        shift=np.interp(t,times,semitones)
        call(freq,'Add point',t,f*2**(shift/12))
    call([freq,obj],'Replace pitch tier')
    res=call(obj,'Get resynthesis (overlap-add)').values[0].copy()
    if abs(len(res)-end)>.01*rate:raise ValueError('开场时长有漂移')
    res=np.pad(res,(0,max(0,end-len(res))))[:active]
    res*=10**(np.interp(np.arange(active)/rate,times,gain)/20)
    res*=np.sqrt(np.mean(y[:active]**2)/max(1e-10,np.mean(res**2)))
    k=min(round(.042*rate),active//4)
    r=np.linspace(0.,1.,k)
    res[-k:]=res[-k:]*(1-r)+y[active-k:active]*r
    res[:k]=y[:k]*(1-r)+res[:k]*r
    out[:active]=res
    return out

