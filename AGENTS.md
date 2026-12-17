# 项目修改与同步

在本机仓库中运行 `git config --local --bool --get workbench.autoSync` 检查是否已启用自动同步。仅当输出为 `true` 且当前分支为 `main` 时，执行以下约定。用户当次另有要求时以当次要求为准。

1. 开始修改前检查工作区和上游状态，保留已有改动。仅在确认不会覆盖本机改动时快进同步远端更新。
2. 每次完成项目修改后，运行与改动相关的本地测试，核对差异和暂存内容。只提交本次工作涉及的文件或改动片段，不混入其他未完成的修改。
3. 目标为公开仓库 [windy-sister/Cross-platform-video-publishing](https://github.com/windy-sister/Cross-platform-video-publishing) 的 `main` 分支。不要提交账号配置、凭据、浏览器数据、私人素材、发布台账、运行日志、模型或依赖目录。
4. 完成检查后主动创建 Git 提交，无需再次询问。本机的 `post-commit` 钩子会自动推送。若本次只要求本地提交，提交前临时设置环境变量 `WORKBENCH_SKIP_SYNC=1`，并跳过下一步推送。
5. 推送后核实远端 `main` 与本地提交一致。若未同步，检查原因并安全重试，必要时执行 `git push origin HEAD:refs/heads/main`。禁止强制推送。遇到无法安全处理的冲突或持续的权限、网络问题时，保留本地提交并明确说明未同步的原因。
6. 完成时简要报告验证结果、提交和同步状态。没有项目改动时不创建空提交。
