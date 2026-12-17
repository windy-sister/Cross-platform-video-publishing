"""Local synthetic percussion, bass and transition accents. No sample library."""
import numpy as np
from math import pi
TAU=2*pi

def transition(kind,gain,cut,mix,sr,rng):
    t=np.arange(sr)/sr
    noise=rng.standard_normal(sr)
    air=np.convolve(noise,np.ones(17)/4.12,'same')
    up={'rotor':.25,'tunnel':.29,'glitch':.09,'wave':.19}.get(kind,.15)
    mix(cut-up,gain*.09*air*np.exp(-abs(t-up)*14))
    low=np.sin(TAU*(44*t+3.62*(1-np.exp(-37*t))))*np.exp(-10*t)
    snap=noise*np.exp(-58*t)
    if kind=='slash':
        fx=.25*air*np.exp(-20*t)+.20*np.sin(TAU*(260*t+18*(1-np.exp(-50*t))))*np.exp(-27*t)
    elif kind=='tunnel':
        mix(cut-up,.135*gain*np.sin(TAU*(94*t+480*t**2))*np.exp(-abs(t-up)*17))
        fx=.3*np.sin(TAU*(60*t+28*(1-np.exp(-14*t))))*np.exp(-8*t)+.34*low
    elif kind=='rotor':
        fx=.20*air*(.5+.5*np.cos(TAU*(39*t-34*t*t)))**3*np.exp(-5*t)
        fx+=.12*np.sin(TAU*(216*t+24*(1-np.exp(-12*t))))*np.exp(-10*t)
    elif kind=='split':
        fx=.17*air*np.exp(-11*t)
        for d in [0,.128]:
            z=np.maximum(0,t-d)
            fx+=.22*(z>0)*noise*np.exp(-85*z)
            for f in [225,447,842,1610]:fx+=.085*np.sin(TAU*f*z)*np.exp(-24*z)
    elif kind=='redline':
        fx=.21*np.sin(TAU*(721*t+144*t*t))*np.exp(-26*t)+.14*air*np.exp(-10*t)
    elif kind=='wave':
        fx=.35*low+.13*air*np.exp(-6*t)+.074*np.sin(TAU*(128*t+41*t**2))*np.exp(-5*t)
    elif kind=='glitch':
        fx=np.zeros_like(t)
        for k,f in enumerate([420,710,204,980]):
            sl=slice(int(k*.038*sr),int((k+.77)*.038*sr))
            fx[sl]=.132*np.sign(np.sin(TAU*f*t[sl]))+.067*noise[sl]
    else:raise ValueError(kind)
    mix(cut,gain*(.5*low+.1*snap+fx))

def score(mix,sr,length,opts,rng):
    beat=60/float(opts.get('bpm',150));gain=opts.get('gain',.68)
    t=np.arange(sr)/sr
    kick=.64*np.sin(TAU*(48*t+2.42*(1-np.exp(-57*t))))*np.exp(-14*t)
    for step in range(int(np.ceil(length/beat*4))):
        pos=step*beat/4
        n=step%32
        if length-pos<beat*1.95:
            if length-pos>beat*1.7:mix(pos,gain*kick)
            continue
        if n in (0,6,10,16,19,22,28) or step%16==0:
            mix(pos,gain*kick)
        if n in (8,24):
            noise=rng.standard_normal(sr)
            roll=noise-np.roll(noise,1)*.58
            env=sum((t>=d)*np.exp(-np.maximum(0,t-d)*54) for d in [0,.009,.021])
            mix(pos,gain*(.125*roll*env+.34*np.sin(TAU*(172*t+.71*(1-np.exp(-66*t))))*np.exp(-20*t)))
        if n%2==0 or n in (13,15,27,29,31):
            noise=rng.standard_normal(sr)
            hat=(noise-np.roll(noise,1))*np.exp(-t*(28 if n in (6,22) else 106))
            mix(pos,gain*hat*(.045 if n%4==2 else .026))
        if n in (0,6,10,16,19,22,28,30):
            hz=[49,49,58.27,43.65,49,49,65.41,46.25][int(step//16)%8]
            dur=(3.8 if n in (0,10,22) else 1.72)*beat/4
            phase=TAU*(hz*t+.155*(1-np.exp(-44*t)))
            bass=np.tanh(1.7*np.sin(phase)+.55*np.sin(phase*2+.3)+.34*np.sin(phase*3))
            gate=np.minimum(1,np.maximum(0,(dur-t)*28))*(1-np.exp(-58*t))
            mix(pos,gain*.32*bass*gate)
        if n in (2,12,18,26,31):
            hz=[392,587.33,466.16,349.23,293.66][[2,12,18,26,31].index(n)]
            bell=np.sin(hz*TAU*t+1.54*np.exp(-22*t)*np.sin(hz*TAU*t*2.02))
            tone=.115*gain*bell*np.exp(-12*t)*(1-np.exp(-400*t))
            mix(pos,tone);mix(pos+beat*.75,.24*tone)
