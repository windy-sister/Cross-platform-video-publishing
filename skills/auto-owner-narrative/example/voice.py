import asyncio
import json
import sys
from pathlib import Path

root = Path(__file__).resolve().parent

import edge_tts

rows = json.loads((root / '口播.json').read_text('utf-8'))
voice = root / '人声'
voice.mkdir(exist_ok=True)

async def main():
    sem = asyncio.Semaphore(3)
    async def speak(i, row):
        async with sem:
            line = '，'.join(row).replace('小米YU7','小米御七') + '。'
            for attempt in range(3):
                try:
                    audio = bytearray()
                    marks = []
                    async for chunk in edge_tts.Communicate(line, 'zh-CN-XiaoxiaoNeural', rate='+0%', boundary='WordBoundary').stream():
                        if chunk['type'] == 'audio':
                            audio.extend(chunk['data'])
                        elif chunk['type'] == 'WordBoundary':
                            marks.append(chunk)
                    assert audio and marks
                    (voice / f'{i}.mp3').write_bytes(audio)
                    (voice / f'{i}.json').write_text(json.dumps(marks, ensure_ascii=False),'utf-8')
                    return
                except Exception:
                    if attempt == 2:
                        raise
                    await asyncio.sleep(1)
    await asyncio.gather(*(speak(i, row) for i, row in enumerate(rows)))

asyncio.run(main())
