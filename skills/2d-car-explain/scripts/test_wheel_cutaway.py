import unittest
from math import cos, sin, radians
from PIL import Image
from wheel_cutaway import wheel_cutaway, wheel_mask, wheel_phase


class WheelCutaway(unittest.TestCase):
    def test_open_move_close(self):
        size = (160, 112)
        shell = Image.new("RGBA", size, (203, 100, 40, 255))
        shell.putpixel((25, 46), (1, 1, 1, 0))
        mech = Image.new("RGBA", size, (0, 0, 0, 255))
        mech.putpixel((115, 48), (50, 0, 50, 0))
        mask = wheel_mask(size, [(30, 46, 14, 29), (115, 48, 14, 29, 90)], 2)
        source = shell.tobytes()
        values = []
        for t in [0, .25, .5, .75, 1, 0]:
            plate = wheel_cutaway(shell, mech, mask, t)
            values.append(plate.getpixel((30, 46))[0])
            for point in [(25, 46), (115, 48), (78, 52), (2, 2)]:
                self.assertEqual(plate.getpixel(point), shell.getpixel(point))
            self.assertEqual(plate.getchannel('A').tobytes(), shell.getchannel('A').tobytes())
        self.assertEqual(values[:-1], sorted(values[:-1], reverse=True))
        self.assertLess(values[-2], 30)
        self.assertEqual(plate.tobytes(), source)
        self.assertEqual(shell.tobytes(), source)
        self.assertGreater(mask.getpixel((135, 48)), mask.getpixel((115, 68)))

    def test_projection(self):
        for n in range(90):
            a = radians(n-45)
            t = (n-45)*.06
            x, y = 50+n, 250-n
            w, h = 25+n/5, 58+n/9
            p = (x+w*cos(t)*cos(a)-h*sin(t)*sin(a), y+w*cos(t)*sin(a)+h*sin(t)*cos(a))
            self.assertAlmostEqual(wheel_phase(p, (x,y), (w,h), n-45), t)

    def test_invalid(self):
        with self.assertRaises(ValueError):
            wheel_mask((100,100), [])
        with self.assertRaises(ValueError):
            wheel_phase((2,1), (1,1), (0, 4))
        with self.assertRaises(ValueError):
            wheel_cutaway(Image.new('RGBA',(8,8)), Image.new('RGBA',(9,9)), Image.new('L',(8,8)))


if __name__ == "__main__":
    unittest.main()

