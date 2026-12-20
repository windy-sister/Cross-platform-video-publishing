"""Offline regression tests for the native 036 camera."""
import unittest
from pathlib import Path
import travel


class Travel(unittest.TestCase):
    def test_turn_and_pass(self):
        for sign in (-1,1):
            for rear,mode in [(-6,'bend'),(5,'lane_change')]:
                s=dict(front_deg=sign*16,rear_deg=sign*rear,frames=144)
                stats=travel.audit(s)
                self.assertEqual(stats['mode'],mode)
                self.assertLess(sign*stats['dx'],-80)
                self.assertLess(stats['dy'],-80)
                samples=[travel.pose(s,i/144) for i in range(145)]
                self.assertTrue(all(a[5]<b[5] for a,b in zip(samples,samples[1:])))
                self.assertEqual(samples[-1][3:5],(0,0))
                self.assertGreater(samples[72][3]*sign,0)
                self.assertGreater(samples[72][4]*sign*rear,0)
                if mode=='lane_change':
                    self.assertLess((samples[0][0]-samples[0][6])*(samples[-1][0]-samples[-1][6]),0)

    def test_continuous_lane_change(self):
        for rear in [5,-5]:
            a=dict(kind='overhead',frames=85,front_deg=16,rear_deg=rear)
            b=dict(a,frames=177)
            travel.prepare(dict(shots=[a,b]),Path.cwd())
            end=travel.progress(a,84)
            start=travel.progress(b,0)
            self.assertAlmostEqual(start-end,1/261)
            self.assertLess(abs(travel.pose(a,end)[0]-travel.pose(b,start)[0]),6)
            b['replay']=True
            travel.prepare(dict(shots=[a,b]),Path.cwd())
            self.assertEqual(travel.progress(b,0),0)
            self.assertEqual(travel.progress(a,84),1)

    def test_straight(self):
        result=travel.audit(dict(front_deg=0,rear_deg=0,frames=144))
        self.assertEqual(result['dx'],0)
        self.assertLess(result['dy'],-80)
        self.assertGreater(result['scroll'],1000)

    def test_reject_inconsistent_shots(self):
        for shot in [dict(kind='hero',view='rear_quarter',frames=48),
                     dict(kind='hero',view='front_quarter',frames=105,nose='left'),
                     dict(kind='overhead',frames=200,travel_mode='bend',front_deg=9,rear_deg=4)]:
            with self.assertRaises(ValueError):
                travel.prepare(dict(shots=[shot,dict(kind='drive',frames=600)]),Path.cwd())


if __name__=='__main__':
    unittest.main()
