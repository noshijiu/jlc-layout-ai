# 演示视频录屏脚本（2.5 分钟极简通关版）

> 赛事要求：不要求露脸和专业剪辑，但必须完整包含 **① 使用场景、② 操作演示（含正常 + 条件变化/异常场景）、③ 完成情况与现有限制**，且视频简介或标签必须完整保留 `#嘉立创EDA AI生态热身赛`。

---

## 一、录屏前 30 秒准备
1. 打开一个 PowerShell 窗口，执行 `cd "c:\Users\Administrator\Desktop\AI驱动硬件开发工具生态热身赛\jlc-layout-ai"`，把字体放大到清晰可见。
2. 用浏览器预先打开本地总览页：`reports/index.html`（先运行一次 `npm run demo` 生成最新报告）。
3. （加分项）在嘉立创 EDA 专业版 GUI 中打开 `reports/sandbox/case5-stm32-power-hs-board/case5-stm32-power-hs-board.eprj3`，方便最后展示真实可编辑 PCB 与 0 DRC 面板。

---

## 二、分镜录屏节奏（总计约 2 分 30 秒）

### 第 1 段：使用场景与痛点（0:00 – 0:25）
- **画面**：打开 GitHub 仓库主页 `https://github.com/noshijiu/jlc-layout-ai`，展示架构图与 README。
- **旁白/字幕要点**：
  > 大家好，这是我参加 `#嘉立创EDA AI生态热身赛` 工具生态赛道的作品 **`jlc-layout-ai`（Layout 工程师 AI 助手）**。针对嘉立创 EDA 专业版在复杂异形板框（凹多边形 + 内部挖孔）、高速差分/等长布线与电源地铺铜中的重复劳动，本项目实现了零第三方依赖的确定性 Layout 引擎、CLI、标准 MCP Server 与实机零 DRC 闭环。

### 第 2 段：正常场景端到端实操演示（0:25 – 1:30）
- **画面 1（终端）**：运行 `node bin/jlc-layout.mjs doctor` 和 `node bin/jlc-layout.mjs stackups`，展示自动探测本机 JLCEDA Pro v4.1.128 与内置嘉立创 2层/4层真实阻抗叠层。
- **画面 2（终端）**：运行 `npm run demo`（或直接运行 `node bin/jlc-layout.mjs run reports/sandbox/case5-stm32-power-hs-board --with-eda`），展示：
  - 10 器件/30 焊盘/2 挖孔工业阶梯板：**越界/碰撞 `9/6 → 0/0`**、**HPWL 缩短 60.6%**、**布通率 `0% → 100%`**；
  - `USB_HS` **紧耦合平行差分（62.8%，0.000mm 偏差）**、`SPI_BUS` 蛇形等长收敛、**45° 倒角 86.8%**、**3W 串扰合规 100%**；
  - `lceda-pro format validate` PASS + 实机无头 `rebuildAllCopperRegions()` 原生重建覆铜 + **实机 DRC = 0、飞线 = 0**。
- **画面 3（浏览器）**：切到 `reports/index.html` → 点进 `case5-stm32-power-hs-board.html`，现场用鼠标滚轮缩放、拖拽并切换「顶层 L1 / 底层 L2 / 异形铺铜 / GND 缝合孔」开关，展示 Before vs After 对比与 SI/PI 寄生/IR-Drop 数据表。
- **画面 4（嘉立创 EDA 专业版客户端）**：切到 JLCEDA Pro GUI，展示生成的 L 形/阶梯异形板真实可编辑走线、覆铜与 0 DRC 面板；回到终端演示 `node bin/jlc-layout.mjs export ...` 一键导出 Gerber.zip + BOM.csv + PickAndPlace.csv。

### 第 3 段：条件变化与异常场景演示（1:30 – 2:05）
- **画面（终端）**：
  1. **极限不可行约束（Case 3）**：运行 `node bin/jlc-layout.mjs plan examples/case3-infeasible-constraints`，展示超大挖孔无可行域时精准返回 `placement_infeasible`（退出码 `2`），拒绝越界写入；
  2. **异常损坏文件（Case 4）**：运行 `node bin/jlc-layout.mjs plan examples/case4-corrupted-abnormal --json`，展示拦截 `MISSING_DELIMITER@L2` 与 `INVALID_BODY_JSON@L3`（退出码 `1`），零崩溃且零破坏原文件；
  3. **任意真实工程自动识别**：运行 `node bin/jlc-layout.mjs init-constraints <真实.eprj3工程> --json`，展示无配置文件时自动识别差分对与锁定接插件。

### 第 4 段：立项目标完成度、现有限制与复现方法（2:05 – 2:30）
- **画面**：展示终端 `npm test` 全部通过截图与 `docs/ACCEPTANCE.md` 目标验收表。
- **旁白/字幕要点**：
  > 6 项立项目标加权完成度 100%，GitHub Actions 离线 CI 与本机 JLCEDA Pro 实机测试全部通过。现有限制：当前网格布线器面向 2 层及 4 层表层/底层布线，暂未对内电层做盲埋孔微孔布线，超高密度 BGA（<0.4mm pitch）建议结合编辑器交互微调。仓库零外部依赖，克隆后一行 `npm test` / `npm run demo` 即可完整复现，欢迎试用！

---

## 三、视频发布标题与简介模板（可直接复制）

- **推荐标题**：`【嘉立创EDA AI生态热身赛】jlc-layout-ai：异形板分区布局 + 紧耦合差分/45°等长布线 + 铺铜 0 DRC 工具链实战演示`
- **推荐简介**：
  > 参加 #嘉立创EDA AI生态热身赛 （工具生态赛道）参赛作品演示！  
  > 项目名称：jlc-layout-ai（Layout 工程师 AI 助手）  
  > 开源仓库：https://github.com/noshijiu/jlc-layout-ai  
  > 核心能力：复杂凹多边形/双挖孔异形板模块化分区布局、Hammerstad-Jensen 叠层差分阻抗求解与紧耦合布线、PathFinder 拆线重布、45° 高速倒角、滑窗蛇形等长调优、异形内缩铺铜与缝合过孔、SI/PI 寄生与 IR-Drop 基线量化评测、无头 lceda-pro 原生覆铜重建与 0 DRC 复验、一键导出 Gerber/BOM/坐标文件，以及零依赖标准 MCP Server（6 Tools）。  
  > 零外部依赖，克隆仓库后运行 `npm test` 或 `npm run demo` 即可一键复现全部 5 大工程案例！  
  > #嘉立创EDA AI生态热身赛 #嘉立创EDA #PCB设计 #EDA工具链 #开源硬件
