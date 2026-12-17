# 50 套商业信息图无框显示框架选型手册（`frameworks/`）

为避免视频批量制作后版式雷同，`auto-biz-infographic` 内置 **10 大类 × 5 套 = 50 套**相互独立的无框显示框架（全部基于深藏青蓝图底、支持 `cuesSec` 口播分拍弹出、无 PPT 圆角方框、无背景浅色水印数字）。

## 跨期去重轮换原则
- **单片零重复**：每条 8–10 幕短视频内，严禁重复使用同一个 `framework` ID。
- **跨期轮换**：相邻两期视频尽量错开同一大类内的不同编号（例如上期销量冲顶用了 `01 surge_curve`，下期优先用 `02 bar_race_h`、`03 bar_columns_v` 或 `05 milestone_stairs`；上期收尾用了 `46 category_rewrite`，下期可换 `47 verdict_scale`、`48 quote_spotlight`、`49 next_target_radar` 或 `50 checklist_summary`），连续做 5 期 50 幕都能完全不重样。

---

## 完整 50 框架索引表

### 一、销量与增长趋势类（`cat01_growth.jsx`）
| 编号 | Framework ID | 视觉结构与适用场景 |
| :--- | :--- | :--- |
| 01 | `surge_curve` | 边到边脉冲飙升曲线 + 车体沿曲线爬坡 + 标杆虚线（适合大定破纪录、反超标杆） |
| 02 | `bar_race_h` | 横向动态竞速排名条（适合月销 TOP 榜、多车销量横评） |
| 03 | `bar_columns_v` | 竖向阶梯爆发柱状图 + 底部金句卡（适合季度增长、交付爬坡） |
| 04 | `cliff_drop` | 断崖跌落红曲线 + 斜切吐槽红章（适合挑战者上市即巅峰、油车失速） |
| 05 | `milestone_stairs` | 阶梯式破圈里程碑（适合 3 分钟 / 1 小时 / 首月关键时间节点） |

### 二、竞品硬刚与对比类（`cat02_versus.jsx`）
| 编号 | Framework ID | 视觉结构与适用场景 |
| :--- | :--- | :--- |
| 06 | `dual_size_stack` | 上下双车实车侧影 + 轴距/价格差值标尺（适合越级体量打低价带） |
| 07 | `split_vs_clash` | 左右分屏硬刚对撞 + 中心发光 VS 徽章（适合双阵营优劣直给） |
| 08 | `tug_of_war` | 双向拔河力量占比条（适合多指标左右拉锯对照） |
| 09 | `price_tier_ladder` | 错位定价阶梯图（适合价格带下探、中大型打中型价） |
| 10 | `domino_chain` | 行业多米诺倒逼传导图（适合爆款逼迫老对手改款升级） |

### 三、机械、三电与技术原理类（`cat03_tech.jsx`）
| 编号 | Framework ID | 视觉结构与适用场景 |
| :--- | :--- | :--- |
| 11 | `chassis_xray` | 上下底盘架构拓扑对照（前驱扭力梁 vs 后驱多连杆独悬） |
| 12 | `voltage_pipes` | 400V vs 800V 碳化硅高压流动管道 + 续航进度条 |
| 13 | `charge_dials` | 双大圆环 10%→80% 补能竞速仪表盘 |
| 14 | `battery_pack_cells` | 24 格电池包电芯能量矩阵 + 总电量/百公里电耗卡 |
| 15 | `aero_wind_tunnel` | 空气动力学低风阻流线风洞图 + Cd 系数卡 |

### 四、空间、尺寸与实车姿态类（`cat04_space.jsx`）
| 编号 | Framework ID | 视觉结构与适用场景 |
| :--- | :--- | :--- |
| 16 | `space_blueprint` | 正侧实车 + 车长/轴距双标尺 + 前备厢容积高亮 |
| 17 | `car_hud_cruise` | 边到边滚动荧光公路 + 3/4 实车巡航 + 3 枚 HUD 标签 |
| 18 | `orbital_halo` | 旋转科技轨道环 + 居中 3/4 主角 + 3 条战略横幅 |
| 19 | `trunk_luggage_grid` | 四宫格储物容积可视化格栅（前备厢/常规/放倒/储物格） |
| 20 | `seat_cabin_layout` | 车厢俯视座椅布局 + 后排腿部余量标尺 |

### 五、座舱、屏幕与智能生态类（`cat05_cockpit.jsx`）
| 编号 | Framework ID | 视觉结构与适用场景 |
| :--- | :--- | :--- |
| 21 | `cinema_cockpit` | 边到边上下羽化实景座舱 + 3 枚实色 HUD 胶囊 + 痛点/解药卡 |
| 22 | `ecosystem_hub` | 中心车机辐射互联拓扑图（手机/家居/穿戴/车载四向流动） |
| 23 | `adas_sensor_cone` | 激光雷达 + 视觉感知扇区脉冲扫描图 |
| 24 | `chip_tops_bars` | 智驾/座舱芯片算力 TOPS 对比进度条 |
| 25 | `ui_fluency_split` | 15fps 卡顿老人机 vs 60fps 旗舰流畅座舱双屏对照 |

### 六、商业策略与战略模型类（`cat06_strategy.jsx`）
| 编号 | Framework ID | 视觉结构与适用场景 |
| :--- | :--- | :--- |
| 26 | `strategy_triangle` | 三角战略支点能量连线图（三步硬棋稳定模型） |
| 27 | `quadrant_matrix` | 四象限商业定位矩阵（标出蓝海爆款象限） |
| 28 | `funnel_conversion` | 声量 → 进店 → 试驾 → 锁单商业转化漏斗 |
| 29 | `flywheel_loop` | 旋转四阶段商业增长飞轮闭环图 |
| 30 | `supply_chain_stack` | 垂直整合/全域自研成本拆解堆叠条 |

### 七、数据仪表与多维评测类（`cat07_analytics.jsx`）
| 编号 | Framework ID | 视觉结构与适用场景 |
| :--- | :--- | :--- |
| 31 | `hex_radar` | 六维竞争力全息雷达图（双车多边形 + 旋转扫描线） |
| 32 | `dual_rings_kpi` | 双人群/双核心指标环形占比表 + 底部金句条 |
| 33 | `waterfall_cost` | 瀑布流价格/配置价值拆解图 |
| 34 | `heatmap_grid` | 五维胜负热力矩阵格（颜色一眼看清谁赢哪项） |
| 35 | `scorecard_rank` | 商业综合评分卡（三项核心高分拆解） |

### 八、痛点、口碑与市场情绪类（`cat08_sentiment.jsx`）
| 编号 | Framework ID | 视觉结构与适用场景 |
| :--- | :--- | :--- |
| 36 | `stereotype_stamps` | 行业固有“三大妥协”警示卡 + 斜切红章 |
| 37 | `bubble_cloud` | 车主真实热评/弹幕浮动气泡云 |
| 38 | `pain_to_cure` | 左侧痛点 → 箭头转化 → 右侧荧光绿解药三行对照 |
| 39 | `myth_vs_fact` | 直觉误区（✕）vs 商业真相（✓）上下证伪 |
| 40 | `user_persona_cards` | 三类典型买单人群画像卡 |

### 九、时间轴、演进与宏观格局类（`cat09_macro.jsx`）
| 编号 | Framework ID | 视觉结构与适用场景 |
| :--- | :--- | :--- |
| 41 | `vertical_timeline` | 纵向四阶段破局演进时间轴 |
| 42 | `penetration_wave` | 油电逆转渗透率交叉曲线波浪图 |
| 43 | `market_share_pie` | 细分市场头部市占率大圆环切片图 |
| 44 | `price_band_map` | 6万/15万/25万/35万价格带守门员战区图 |
| 45 | `global_export_arcs` | 中国新能源出海全球航线弧线图 |

### 十、商业洞察与互动收尾类（`cat10_closing.jsx`）
| 编号 | Framework ID | 视觉结构与适用场景 |
| :--- | :--- | :--- |
| 46 | `category_rewrite` | 三把刀法汇聚 + 双车王座对峙 + 评论区互动反问 |
| 47 | `verdict_scale` | 商业价值倾斜天平图（决定胜负的关键砝码） |
| 48 | `quote_spotlight` | 电影级大字商业金句聚光灯卡 |
| 49 | `next_target_radar` | 旋转瞄准镜锁定“下一位行业标杆”互动收尾 |
| 50 | `checklist_summary` | 三条核心商业复盘结论逐条勾选打钩 + 互动引导 |
