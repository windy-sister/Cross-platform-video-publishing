import React from 'react';
import {Composition, registerRoot} from 'remotion';
import config from '../project.config.json';
import scenes from './scenes.json';
import {AutoBizVideo} from './Video';

const fps = config.fps || 60;
const totalSec = scenes.reduce((acc, s) => Math.max(acc, s.endSec || 0), 8);
const durationInFrames = Math.max(fps, Math.round(totalSec * fps));

const RemotionRoot = () => (
  <Composition
    id="AutoBizVideo"
    component={AutoBizVideo}
    durationInFrames={durationInFrames}
    fps={fps}
    width={1080}
    height={1920}
  />
);

registerRoot(RemotionRoot);
