"""Offline wheel tests. Run from any directory with python scripts/test_wheel_motion.py."""
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from math import pi
from PIL import Image,ImageDraw
import numpy as np
import wheel_motion as wm
import director,layout,motion,road_show


class WheelMotion(unittest.TestCase):
    def setUp(self):
        temp=TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root=Path(temp.name)
        im=Image.new('RGBA',(900,300))
        d=ImageDraw.Draw(im)
        d.rectangle((5,45,894,235),'#606670')
        for x in (175,725):
            for r,c in ((70,'#191919'),(56,'#d2d2d2'),(52,'#242424')):
                d.ellipse((x-r,229-r,x+r,229+r),fill=c)
            d.rectangle((x-43,217,x-29,239),fill='#ce1718')
            d.line((x,178,x,280),fill='#a7a7a7',width=6)
            d.ellipse((x-7,222,x+7,236),fill='#cecece')
        im.save(self.root/'car.png')
        Image.new('RGB',(1080,1920),'#444444').save(self.root/'road.png')
        self.shot=dict(kind='drive',car='car.png',car_view='side',view='side',side_view=True,
                       frames=96,width=860,background='road.png',ground=1310,rail_y=975,road_y=1100,
                       wheels=[[.18,.71,.088],[.79,.71,.088]],auto_snap_wheels=False,
                       speed=430,track=1,bounce=0,purpose='wheel',fixed='road',action='go',next_subject='exit')
        wm.prepare(self.shot,self.root)

    def test_remeasure_both_hubs_and_contact(self):
        for x,(cx,cy,r,rim,score) in zip((175,725),self.shot['_wheel_fit']):
            self.assertAlmostEqual(cx,x,delta=1.5)
            self.assertAlmostEqual(cy,229,delta=1.5)
            self.assertAlmostEqual(cy+r,299.5,delta=.5)
        self.assertTrue(all(item['fixed_caliper'] for item in wm.audit(self.shot,self.root)))

    def test_rotor_spins_while_red_brake_and_outer_tyre_stay_in_place(self):
        _,parts=wm.setup(self.shot,self.root,860)
        part=parts[0]
        cx,cy=part.axis
        y,x=np.indices(np.asarray(part.mask).shape)
        self.assertFalse(np.asarray(part.mask)[np.hypot(x-cx,y-cy)>=.95*part.radius].any())
        for k in (-1,0,1,2):
            img=np.asarray(wm.tile_at(part,k*part.radius*pi/2,0,False))
            red=(img[:,:,0]>110)&(img[:,:,1]<70)&(img[:,:,2]<70)
            self.assertGreater(red.sum(),50)
            self.assertTrue((x[red]<cx).all())
        self.assertFalse(np.array_equal(wm.tile_at(part,0,0,False),wm.tile_at(part,part.radius*pi/2,0,False)))

    def test_follow_and_regular_tracking_draw_the_same_wheel(self):
        s=self.shot
        s['road_test']=dict(camera='follow',kmh=9,wind_kmh=0,length_m=5)
        road_show.prepare(s,0)
        frame=road_show.draw(s,self.root,6,6,motion.image,True)
        page=layout.Page('',Image.new('RGB',frame.size))
        director.vehicle(page,s,self.root,6,motion.image)
        car,parts=wm.setup(s,self.root,860)
        for part in parts:
            x=round(110+part.left+part.axis[0])
            y=round(1310-car.height+part.top+part.axis[1])
            box=(x-33,y-33,x+33,y+33)
            self.assertTrue(np.array_equal(frame.crop(box),page.im.crop(box)))

    def test_uncalibratable_input_fails(self):
        Image.new('RGBA',(900,300)).save(self.root/'blank.png')
        with self.assertRaises(ValueError):
            wm.prepare(dict(self.shot,car='blank.png'),self.root)
        with self.assertRaises(ValueError):
            wm.setup(dict(self.shot,caliper_mask='road.png'),self.root,860)


if __name__=='__main__':
    unittest.main()
