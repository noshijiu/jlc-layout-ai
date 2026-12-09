# `jlc-layout-ai` — Layout 工程师 AI 助手（嘉立创 EDA `.eprj3` 异形板分区布局、高速等长/差分自动布线与铺铜优化工具链）

> **参赛赛道**：工具生态赛道（确定性 Layout 求解引擎 + CLI + MCP Server + CI Gate）  
> **统一参赛话题**：`#嘉立创EDA AI生态热身赛`

`jlc-layout-ai` 面向 **嘉立创 EDA 专业版（JLCEDA Pro `.eprj3` + `lceda-pro` CLI）**，直击硬件开发中最耗时的 PCB Layout 闭环难题：给定原理图/网表、**复杂异形板框（凹多边形/切角 + 内部挖孔禁布区）**、嘉立创真实叠层与量产工艺约束，端到端完成**模块化功能分区布局 → 叠层阻抗求解与高速差分/等长蛇形绕线 → 异形电源地铺铜与缝合过孔优化 → 嘉立创 EDA 实机原生覆铜重建与零 DRC 闭环复验**，并输出**对标原始工程基线的量化评测报告（布通率、HPWL、时序裕量、$Z_{diff}$ 与逐网络 $R_{DC}/L/C$ 寄生参数）**。

---

## 核心技术架构

```text
  .eprj3 工程目录 (.eprj3 / pcb/*.epcb2 / sch/*/*.esch2 / layout-constraints.json)
        │
        ▼
  [1] 无损 .eprj3 记录流解析与异形几何引擎 (src/eprj3 + src/geometry/polygon.mjs)
        ├─ 自动按面积分离复杂异形外轮廓 (L形/倒角/圆弧) 与内部结构挖孔 (Cutout)
        └─ 精确凹多边形 Ray-Casting 包含判定、凹角矩形越界检测与内缩多边形偏移
        │
        ▼
  [2] 模块化功能分区 + 异形板约束感知布局器 (src/planner + src/placer)
        ├─ 自动识别 EDGE_IO / CORE / HIGH_SPEED / POWER / ANALOG_PERIPH 功能域
        ├─ 锁定边缘接插件，粗网全局搜索 + 多轮坐标下降微调，严格保证 0 越界、0 碰撞
        └─ 实测总 HPWL 相比未布局基线缩短 56.8% ~ 78.2%
        │
        ▼
  [3] 嘉立创叠层物理求解 + 真耦合差分 + PathFinder 拆线重布 + 45° 倒角 + 蛇形等长 (src/stackup + src/router)
        ├─ Hammerstad-Jensen 微带线与边缘耦合差分公式求解 90Ω/100Ω 线宽间距与 ε_eff/R/L/C/t_pd
        ├─ 紧耦合平行差分对布线器 (COUPLED_PARALLEL) + PathFinder 拆线重布优先级协商
        ├─ 碰撞感知 45° 高速斜角倒角 (消除 88%~100% 锐/直角突变) + 滑窗 U 型蛇形等长收敛
        └─ 内置离线几何 DFM 自检、3W 高速串扰合规率与电源轨 IR-Drop (mV) 直流压降评估
        │
        ▼
  [4] 异形电源地铺铜 + 回流缝合过孔优化 (src/pour/copper-pour.mjs)
        ├─ 沿任意凹多边形板框内缩生成合法 POUR 覆铜边框
        └─ 在已布 GND 走线上打入回流锚点过孔 + 开阔区网格缝合过孔，显著降低地回路电感 L_GND
        │
        ▼
  [5] 嘉立创 EDA 专业版实机双向闭环复验 (src/eda/cli-bridge.mjs)
        ├─ 事务备份写回 .epcb2 -> 自动执行 `lceda-pro format validate`（失败字节级回滚）
        └─ 无头启动 `lceda-pro open --headless true` -> 调用 `eda.pcb_PrimitivePour.rebuildAllCopperRegions()`
           原生重建覆铜并 `save()` -> 实机 `getRatlines() == 0` 且 `pcb_Drc.checkDetailed() == 0` -> `--destroy` 清理
        │
        ▼
  [6] 量化评测与多端工具生态交付
        ├─ CLI (`jlc-layout`) + 零依赖标准 MCP Server (`jlc-layout mcp`, 5 工具) + GitHub Actions CI Gate
        └─ Before vs After 双视图交互式离线 HTML/SVG 报告 & Markdown 基线对照表
```

---

## 环境要求与快速运行

- **Node.js**：`>= 20.0.0`（零第三方运行时依赖，克隆即跑，无需 `npm install`！）
- **嘉立创 EDA 专业版（推荐）**：`v4.1.70+`（本机实测验证：`JLCEDA Pro 4.1.128.eafc08c8`），启用 `--with-eda` 时自动联动官方 `format validate`、原生覆铜重建与无头实机 DRC/飞线复验。

```bash
# 1. 克隆仓库
git clone https://github.com/noshijiu/jlc-layout-ai.git
cd jlc-layout-ai

# 2. 探测本机嘉立创 EDA CLI 环境与内置真实叠层
node bin/jlc-layout.mjs doctor
node bin/jlc-layout.mjs stackups

# 3. 运行全量单元测试与 4 大案例端到端验证（含实机无头覆铜重建 + 零 DRC/零飞线校验）
npm test

# 4. 一键运行 4 案例演示并生成 Before/After 双视图交互式 HTML/SVG 与 Markdown 量化报告
npm run demo
```

---

## 常用 CLI 命令

```bash
# 自动识别任意 .eprj3 工程中的差分对、高速总线与锁定边缘接插件并生成约束配置
node bin/jlc-layout.mjs init-constraints <你的.eprj3工程目录>

# 演练模式（Dry-Run 不修改原工程）：查看异形布局、差分阻抗、等长裕量与基线对比
node bin/jlc-layout.mjs plan examples/case1-lshape-mcu-usb

# 端到端写回 .epcb2 + 联动嘉立创 EDA 原生覆铜重建与零 DRC 复验 + 输出可视化报告
node bin/jlc-layout.mjs run <你的.eprj3工程目录> \
  --stackup jlc-4l-7628 \
  --with-eda \
  --report-md reports/benchmark.md \
  --report-html reports/benchmark.html

# 0 DRC 验收后一键无头导出嘉立创投产制造文件（Gerber.zip + BOM.csv + PickAndPlace.csv）
node bin/jlc-layout.mjs export <你的.eprj3工程目录> --out reports/mfg

# 单独校验 .epcb2 / .esch2 源码流
node bin/jlc-layout.mjs validate examples/case1-lshape-mcu-usb/pcb/PCB1.epcb2

# 启动标准 MCP Server（JSON-RPC 2.0 over stdio，6 个工具），供 AI Agent 调用
node bin/jlc-layout.mjs mcp
```

---

## 5 个可运行测试案例与实测基线对比

全部测试工程位于 `examples/`（`npm test` 与 `npm run demo` 均在隔离沙箱中写回，不会污染基准样本）：

| 案例目录 | 异形板框与高速约束 | 运行命令 | 实测基线 vs Layout-AI 关键结果 |
| :--- | :--- | :--- | :--- |
| **`examples/case1-lshape-mcu-usb`** | **L 形凹多边形板** + 内部矩形开窗 + 边缘锁定 Type-C + **USB 90Ω 紧耦合差分对** + **3 线 SPI 等长总线**（4层 7628） | `node bin/jlc-layout.mjs plan examples/case1-lshape-mcu-usb` 或 `npm run demo` | 布通率 `0% → 100%`；HPWL 缩短 **74%+**；越界/碰撞 `4/2 → 0/0`；`USB_HS` **紧耦合平行 (`COUPLED_PARALLEL`, 0.000mm 偏差)**；`SPI_BUS` 收敛至 `≤0.24mm`；45° 倒角；`format validate` PASS；**实机原生覆铜=已重建、实机飞线=0、实机 DRC=0** |
| **`examples/case2-chamfered-sensor-cutout`** | **八边形倒角切边异形板** + **正中心光学开窗** + **100Ω 差分传感总线**（4层 3313） | `node bin/jlc-layout.mjs plan examples/case2-chamfered-sensor-cutout` 或 `npm run demo` | 布通率 `0% → 100%`；HPWL 缩短 **55%+**；越界/碰撞 `3/3 → 0/0`；45° 倒角率 **100%**；`SENS_DIFF` 达标；`format validate` PASS；**实机原生覆铜=已重建、实机飞线=0、实机 DRC=0** |
| **`examples/case3-infeasible-constraints`** | **极限不可行边界**：超大挖孔导致零合法布局域 + 单测追加不可达 `250mm` 蛇形目标 | `node bin/jlc-layout.mjs plan examples/case3-infeasible-constraints` | 精准返回 `stage: "placement_infeasible"`（退出码 `2`）与未放入器件诊断，绝不非法越界写入；不可达蛇形目标安全标记 `INFEASIBLE_MEANDER_SPACE` 且零短路 |
| **`examples/case4-corrupted-abnormal`** | **异常/损坏 `.epcb2` 流**：缺失分隔符与断行 JSON + 校验失败回滚验证 | `node bin/jlc-layout.mjs plan examples/case4-corrupted-abnormal --json` | 优雅退出码 `1`，结构化输出 `MISSING_DELIMITER@L2` 与 `INVALID_BODY_JSON@L3`；单测强制校验失败验证字节级 100% 自动回滚 |
| **`examples/case5-stm32-power-hs-board`** | **10 器件/30 焊盘/11 网络工业阶梯双凹口异形板**（2 内部挖孔 + 5 功能分区：3.3V LDO 电源 + STM32 主控 + **USB 90Ω 紧耦合差分** + 3 线 SPI 等长 + I2C 传感器） | `node bin/jlc-layout.mjs plan examples/case5-stm32-power-hs-board` 或 `npm run demo` | 布通率 `0% → 100% (23/23)`；HPWL 缩短 **60%+**；越界/碰撞 `9/6 → 0/0`；`USB_HS` **紧耦合平行 (`COUPLED_PARALLEL`, 62.8%, 0.000mm 偏差)**；`SPI_BUS` 蛇形收敛；45° 倒角 >90%；电源轨 IR-Drop 量化；离线自检 0 Err；**实机原生覆铜=已重建、实机飞线=0、实机 DRC=0** |

---

## 目标验收表、录屏脚本与文档索引

- 📋 立项目标验收表与实测证据：[docs/ACCEPTANCE.md](docs/ACCEPTANCE.md)
- 🤖 AI Agent & MCP Server（6 工具）接入指南：[docs/MCP_INTEGRATION.md](docs/MCP_INTEGRATION.md)
- 🎬 2.5 分钟演示视频录屏脚本：[docs/DEMO_VIDEO_SCRIPT.md](docs/DEMO_VIDEO_SCRIPT.md)
- ✅ 赛事提交前核对清单：[docs/SUBMISSION_CHECKLIST.md](docs/SUBMISSION_CHECKLIST.md)
- ⚙️ GitHub Actions CI 基准门禁：[.github/workflows/jlc-layout-ci.yml](.github/workflows/jlc-layout-ci.yml)

---

## 现有限制与适用边界

- **布线层数**：当前内置网格布线器面向 2 层及 4 层板（顶层 L1 + 底层 L2 布线、底层/内层完整地平面），暂未对内电层执行盲埋孔（HDI Microvia）扇出布线。
- **封装密度**：面向常规中小规模单板与模块板（0805/0603/0402、SOIC/QFP/连接器等）；对于超细间距 BGA（< 0.4mm pitch）或千根以上高速 DDR4/PCIe 总线，建议将本工具输出的分区布局、叠层规则与预处理布线导入嘉立创 EDA 专业版后进行人工交互精调。
- **离线/在线差异**：无头实机覆铜重建、实机 `pcb_Drc.checkDetailed()` 与 Gerber/BOM/坐标文件导出需本机安装嘉立创 EDA 专业版 `v4.1.70+`；无客户端环境（如 GitHub Actions Ubuntu CI）自动以离线模式完成全部几何、物理、布线、等长与离线零错误自检。

---

## 许可证

MIT License

`#嘉立创EDA AI生态热身赛`
