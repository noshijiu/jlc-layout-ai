# AI Agent & MCP 工具生态接入指南 (`jlc-layout-ai`)

`jlc-layout-ai` 内置零第三方依赖的标准 **MCP (Model Context Protocol) JSON-RPC 2.0 stdio 服务端**，可直接接入 **Google Antigravity、Claude Code、Codex、Trae、QoderWork、WorkBuddy 及嘉立创专用 Agent**，让大模型把确定性的异形板几何计算、高速等长绕线、叠层物理阻抗与实机零 DRC 闭环交由专业引擎执行。

## 一、MCP 配置示例

```json
{
  "mcpServers": {
    "jlc-layout-ai": {
      "command": "node",
      "args": [
        "<仓库绝对路径>/bin/jlc-layout.mjs",
        "mcp"
      ]
    }
  }
}
```

## 二、暴露的 6 个标准 MCP 工具

| 工具名称 | 功能说明 | 主要参数 |
| :--- | :--- | :--- |
| `layout_doctor` | 探测本机 `lceda-pro` / `easyeda-pro` 安装路径、版本与运行模式 | 无 |
| `layout_list_stackups` | 列出嘉立创 2层 / 4层真实阻抗叠层（7628 / 3313）与物理工艺参数 | 无 |
| `layout_plan_preview` | 演练模式（Dry-Run）：执行异形分区布局、差分/等长布线与铺铜计算，返回基线对比指标（不改盘） | `path` (必填), `stackup` |
| `layout_run_pipeline` | 端到端写回 `.epcb2`，并自动联动 `lceda-pro format validate` + 原生覆铜重建 + 实机零 DRC/零飞线复验 | `path` (必填), `stackup`, `withEda` |
| `layout_validate_eprj3` | 调用 `lceda-pro format validate` 校验 `.epcb2` / `.esch2` 源码流 | `filePath` (必填) |
| `layout_export_mfg` | 0 DRC 验收后通过无头 `lceda-pro` 一键导出投产制造文件（Gerber.zip + BOM.csv + PickAndPlace.csv） | `path` (必填), `outDir` (必填) |
