# 《立项目标验收表》 — `jlc-layout-ai`（Layout 工程师 AI 助手）

- **项目名称**：`jlc-layout-ai`（Layout 工程师 AI 助手 — 异形板框模块化分区布局、高速差分/等长布线、电源地铺铜优化与基线量化评测工具链）
- **参赛赛道**：**工具生态赛道**（CLI + 确定性求解器 + MCP Server + CI Gate）
- **实测验证环境**：Windows 11 x64 · Node.js `v24.21.0` · **嘉立创 EDA 专业版 `JLCEDA Pro 4.1.128.eafc08c8` (`lceda-pro`)**
- **统一参赛话题**：`#嘉立创EDA AI生态热身赛`

---

## 一、核心目标与加权完成度矩阵

> 赛事作品核验标准：核心目标全部达成，加权完成度 ≥ 80%。本项目实测加权完成度 **100%**。

| 编号 | 目标维度 | 核心 | 权重 | 验收标准（覆盖正常与极限/异常场景） | 对应验证命令 / 用例 | 实测结果 | 达成状态 |
| :--- | :--- | :---: | :---: | :--- | :--- | :--- | :---: |
| **G1** | 复杂异形板框（凹多边形 + 内部挖孔）与 `.eprj3` 双向解析/写回 | 是 | 15% | 精确区分外轮廓与内部开窗/禁布区；Ray-Casting 点在多边形内判定与凹角矩形越界检测 100% 准确；异形内缩多边形用于铺铜；无损写回 `.epcb2` 并通过 `lceda-pro format validate` | `npm test` (`physics-geom.test.mjs`) + `Case 1/2` | 几何单测 3/3 通过；Case 1/2 写回后 `format validate` 均 **0 Error / 0 Warning** | ✅ 已达成 |
| **G2** | 模块化功能分区与异形板约束感知布局 | 是 | 20% | 自动划分 `EDGE_IO / CORE / HIGH_SPEED / POWER / ANALOG_PERIPH` 功能区；保留锁定接插件不动；将越界/落入凹口与开窗内/重叠的基线器件无碰撞放入异形安全域，并显著降低总 HPWL | `npm test` (`Case 1` & `Case 2`) | Case 1 越界/碰撞 `4/2 → 0/0`、HPWL `353.7 → 76.96mm (-78.2%)`；Case 2 越界/碰撞 `3/3 → 0/0`、HPWL `117.6 → 50.8mm (-56.8%)` | ✅ 已达成 |
| **G3** | 叠层阻抗求解、紧耦合差分、45° 倒角、PathFinder 拆线重布与蛇形等长 | 是 | 20% | 基于 Hammerstad-Jensen 求解 90Ω/100Ω 差分线宽间距（误差 < 2Ω）；支持紧耦合平行差分对布线 (`COUPLED_PARALLEL`)、PathFinder 优先级拆线重布、碰撞安全 45° 高速倒角与滑窗蛇形等长收敛 | `npm test` (`Case 1`, `Case 2`, `Case 5`, `physics-geom`) | Case 1/2/5 布通率 **0% → 100%**；Case 1 & Case 5 `USB_HS` 紧耦合平行 (`0.000mm` 偏差)、`SPI_BUS` 全部收敛；45° 倒角率 88%~100% | ✅ 已达成 |
| **G4** | 异形电源地铺铜、缝合过孔与嘉立创 EDA 实机零 DRC 闭环 | 是 | 20% | 自动生成贴合异形外框的内缩 GND 铺铜与回流锚定缝合过孔；离线几何 DFM 自检 0 Error；联动无头 `lceda-pro` 调用 `eda.pcb_PrimitivePour.rebuildAllCopperRegions()` 原生重建覆铜并 `save()`，实机 `getRatlines() == 0` 且 `pcb_Drc.checkDetailed() == 0` | `npm test` (`Case 1`, `Case 2`, `Case 5` `--with-eda`) | Case 1、Case 2 与 **10 器件双挖孔 Case 5** 均通过离线 0 Error 自检、实机原生覆铜重建、**实机飞线 = 0、实机 PCB DRC = 0 违例** | ✅ 已达成 |
| **G5** | 极限不可行约束安全降级与损坏流拦截/回滚（异常场景） | 是 | 10% | 面对超大挖孔无可行域（Case 3A）、不可达 250mm 蛇形等长目标（Case 3B）、损坏 `.epcb2`（Case 4）与校验失败回滚，必须精准诊断、零崩溃、零非法写入与字节级回滚 | `npm test` (`Case 3` & `Case 4`) | 全部边界与异常场景 100% 精准拦截并原样保护磁盘文件 | ✅ 已达成 |
| **G6** | 对标基线 SI/PI 量化评测、MCP Server 与可缩放交互式 SVG 报告 | 否 | 15% | 逐网络提取 $R_{DC}$ / $C$ / $L$ / $t_{pd}$、差分耦合率、3W 串扰合规率、电源轨 IR-Drop 与时序裕量，输出支持缩放/平移/图层切换的 Before/After HTML/SVG 报告、Markdown 对比表、CI Gate 及 5 工具标准 MCP Server | `npm test` (`MCP`) + `npm run demo` | 5 个 MCP 工具实测通过；`reports/` 输出 Case 1/2/5 三套交互式 HTML/SVG 与 Markdown 量化报告 | ✅ 已达成 |

- **核心目标达成度**：5 / 5（100%）
- **加权总完成度**：`15% + 20% + 20% + 20% + 10% + 15% = 100%`
