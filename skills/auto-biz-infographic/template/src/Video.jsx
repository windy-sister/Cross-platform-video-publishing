import React from 'react';
import {AbsoluteFill, Audio, Sequence, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import config from '../project.config.json';
import scenes from './scenes.json';
import {GlobalBackdrop} from './components/GlobalBackdrop';
import {MotionShell} from './components/MotionShell';
import {FrameworkRenderer} from './frameworks';

const SceneNode = ({scene, durationInFrames}) => {
  const localFrame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const globalSec = scene.startSec + localFrame / fps;

  let activeSub = scene.subtitle || '';
  if (scene.cues && scene.cues.length > 0) {
    const hit = scene.cues.find((c) => globalSec >= c.startSec && globalSec < c.endSec);
    if (hit) activeSub = hit.text;
  }

  return (
    <MotionShell scene={scene} subtitle={activeSub} config={config} durationInFrames={durationInFrames}>
      <FrameworkRenderer scene={scene} />
    </MotionShell>
  );
};

export const AutoBizVideo = () => {
  const {fps} = useVideoConfig();
  return (
    <AbsoluteFill>
      <GlobalBackdrop />
      {config.audioFile ? <Audio src={staticFile(config.audioFile)} /> : null}
      {scenes.map((scene, idx) => {
        const from = Math.round(scene.startSec * fps);
        const durationInFrames = Math.max(1, Math.round((scene.endSec - scene.startSec) * fps));
        return (
          <Sequence key={idx} from={from} durationInFrames={durationInFrames}>
            <SceneNode scene={scene} durationInFrames={durationInFrames} />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};
