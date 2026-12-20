"""为美术清单提供按需查看的镜头参考。路径相对 Skill 根目录。"""
from functools import lru_cache
from pathlib import Path
import json

@lru_cache(maxsize=1)
def entries():
    path=Path(__file__).resolve().parents[1]/'references/gallery/原片索引.json'
    return json.loads(path.read_text(encoding='utf-8-sig'))['片段']

def suggest(shot):
    """可在分镜用 gallery_ids 手选或传 [] 关闭。建议不参与渲染。"""
    table={x['id']:x for x in entries()}
    ids=shot.get('gallery_ids')
    if ids is None:
        text=' '.join(str(shot.get(k,'')) for k in ('purpose','title','action','fixed','next_subject','carry'))
        scores=[]
        for i,row in table.items():
            score=sum(len(word) for word in row['keywords'] if word in text)
            if shot.get('kind') in row['kinds']:score+=2
            if score:scores.append((-score,i))
        ids=[i for _,i in sorted(scores)[:2]]
    if not isinstance(ids,list) or any(type(i)!=int or i not in table for i in ids):
        raise ValueError('gallery_ids 请使用动态参考库中已有的数字编号列表')
    return [{'编号':i,'片段':row['title'],'观察':row['note'],'换题':row['adapt'],'动图':row['animation'],'静帧':row['image']}
            for i in dict.fromkeys(ids) for row in [table[i]]]
