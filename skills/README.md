# 视频制作 Skills

这里收录本机开发的视频制作与剪辑技能。打开对应的 SKILL.md 查看适用范围、工作流程和脚本入口。安装时保留所选技能的目录结构，在支持本地技能的工具中加载该目录。公共制作约定见 [制作规范](制作规范.md)。

| Skill | 用途 |
| --- | --- |
| [3d-car-explain](3d-car-explain/SKILL.md) | 汽车机械解说与三维透视 |
| [2d-car-explain](2d-car-explain/SKILL.md) | 036 汽车部件动作图解｜纯二维 |
| [auto-debut-brief](auto-debut-brief/SKILL.md) | 新车快评与海外实拍横屏混剪 |
| [auto-biz-infographic](auto-biz-infographic/SKILL.md) | 汽车商业复盘与 Remotion 信息图 |
| [auto-design-compare](auto-design-compare/SKILL.md) | 汽车工业设计拆解与多车对比 |
| [mechanim](mechanim/SKILL.md) | 058 机械联动动画（MechAnim） |
| [mech-play](mech-play/SKILL.md) | 机械整活局（日常物件与汽车部件的趣味机械科普） |
| [auto-shatter](auto-shatter/SKILL.md) | 059 爆裂拆车秀（AutoBlast）与三维拆解 |
| [auto-owner-narrative](auto-owner-narrative/SKILL.md) | 第一人称车主叙事与双画面剪辑 |
| [video-style-15-owner-ugc](video-style-15-owner-ugc/SKILL.md) | 车主视角实拍与用车短片 |
| [ugc-auto-video](ugc-auto-video/SKILL.md) | 探店、试驾与汽车实拍剪辑 |
| [nana-motion-3d](nana-motion-3d/SKILL.md) | 职场叙事与三维动效 |
| [video-editing-studio](video-editing-studio/SKILL.md) | 人物评论与故事混剪 |
| [replicate-video-edit](replicate-video-edit/SKILL.md) | 逐镜剪辑、时间线重建与比对 |

## 使用前准备

- 先审核口播或文字脚本。获确认后再制作。发布、入池及排期需要单独授权。
- 本目录提供制作规则、程序、配置示例、文字时间线及界面标识。原片、实拍素材、样片、预览图、配音、音乐与字库留在本机。示例引用的媒体路径保留，使用时须补齐有授权的文件。示例中的设备路径按本机环境替换。
- 使用 2d-car-explain 或 3d-car-explain 时，将 [_shared/motion_core.py](_shared/motion_core.py) 一并保留在技能目录的同级 _shared 文件夹下。两者共用轮速、机械运动参数和序列采样工具。
- 036 的新题渲染可独立载入。历史案例模式还需要 assets/case 下的图片和原声。常规行驶使用轮速与路面联动，默认每秒约 6.6 圈，慢速用于挪车等特殊情境。参见[车辆联动](2d-car-explain/references/vehicle-link.md)。
- 车主实拍的配乐检索使用环境变量 VIDEO_BGM_DIR，默认在当前目录的 bgm 子目录查找。第三方配音请自行配置凭据并核验音色使用权限。不要提交凭据、账号、发布台账或个人素材。
- 公开版的 files.sha256.json 仅校验各自目录中收录的文件。历史示例引用的原素材校验值仍用于对应的原件。
