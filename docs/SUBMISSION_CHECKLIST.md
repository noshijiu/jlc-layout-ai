# 赛事提交前最终核对清单 (`jlc-layout-ai`)

- [x] **赛道一致**：工具生态赛道（不强制绑定云端大模型 API Key，零外部依赖 100% 确定性复现）
- [x] **全新公开 GitHub 仓库**：`https://github.com/noshijiu/jlc-layout-ai`（Public，连续真实 Commit 演进记录）
- [x] **中文 README 与统一话题**：`README.md` 完整包含安装步骤、运行命令、5 大案例预期输出、现有限制说明及 `#嘉立创EDA AI生态热身赛`
- [x] **目标验收表**：`docs/ACCEPTANCE.md` 逐项列明核心目标、权重（总计 100% ≥ 80%）、正常/边界/异常验证命令与实测结果
- [x] **≥3 个可运行测试案例**：内置 5 个自包含 `.eprj3` 测试工程（正常 L 形凹板、八边形中心开窗板、10 器件双挖孔工业板、不可行约束边界、损坏异常流拦截）
- [x] **真实深度接入嘉立创 EDA**：`.eprj3` 无损读写 + `lceda-pro format validate` + 无头 `rebuildAllCopperRegions()` + 实机 `getRatlines() == 0` & `pcb_Drc.checkDetailed() == 0` + 一键导出 Gerber/BOM/PickAndPlace + 6 工具标准 MCP Server
- [x] **GitHub Actions CI 离线门禁**：`.github/workflows/jlc-layout-ci.yml` 已在离线模式实测通过
- [ ] **推送最新本地 Commit**：在 `jlc-layout-ai` 目录执行 `git push`
- [ ] **录制并上传演示视频**：按 `docs/DEMO_VIDEO_SCRIPT.md` 录屏 2.5 分钟，发布简介保留 `#嘉立创EDA AI生态热身赛`
- [ ] **赛事页面提交作品**：提交 GitHub 公开仓库地址与演示视频链接（截止日期：2027-02-12）
