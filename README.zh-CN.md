<p align="center"><img src="docs/agent-doctor.png" width="96" height="96" alt="Agent Doctor"></p>
<h1 align="center">Agent Doctor</h1>
<p align="center"><a href="README.md">English</a> · <strong>简体中文</strong> · <a href="README.th.md">ภาษาไทย</a></p>

**在编程助手照着旧说明操作之前，找出已经失效的命令和文件引用。** 支持 Codex、Claude Code、Cursor、Gemini 和 GitHub Copilot。

## 快速开始

安装 Node.js 22 或更高版本，在项目根目录执行以下命令。

```sh
npx agentfile-doctor .
```

假设你把 `package.json` 中的脚本从 `test:unit` 改名为 `test`，但 `AGENTS.md` 里还写着 `npm run test:unit`。Agent Doctor 会报告 `missing-script`，并标出文件和行号。把说明改为 `npm test` 后再扫描一次即可验证修改。

![在示例项目中修复旧命令和失效链接](docs/demo.gif)

默认扫描只读取本地文件，不执行指令中的命令，也不启动 MCP 服务器。无需 API 密钥。首次使用 `npx` 时可能需要从 npm 下载软件包。

## 常用命令

| 用途                                | 命令                                                               |
| ----------------------------------- | ------------------------------------------------------------------ |
| 查看规则说明和修复方法              | `npx agentfile-doctor explain missing-script`                      |
| 输出 JSON 报告                      | `npx agentfile-doctor . --json`                                    |
| 估算 Codex 在当前目录可能加载的指令 | `npx agentfile-doctor inspect --agent codex --target .`            |
| 查找重复指令                        | `npx agentfile-doctor optimize --agent codex`                      |
| 预览新的项目指南                    | `npx agentfile-doctor generate .`                                  |
| 预览同步到 Gemini 的内容            | `npx agentfile-doctor sync --agent gemini`                         |
| 为多个项目写入离线 HTML 报告        | `npx agentfile-doctor workspace ../apps --deep --html report.html` |
| 生成 SVG 评分徽章                   | `npx agentfile-doctor badge . --output badge.svg`                  |

`--deep` 单独估算可能需要额外阅读的文档。`generate` 和 `sync` 默认只显示预览，确认内容后可加 `--write` 写入文件。分享报告前，请检查其中的路径、脚本名和服务器名。

## 项目配置

如需调整规则，在项目根目录创建 `.agentdoctor.json`。

```json
{
  "ignore": ["archive/**"],
  "respectGitignore": true,
  "maxTokens": 8000,
  "rules": {
    "missing-file": "error",
    "instruction-conflict": "warning"
  }
}
```

规则级别可选 `error`、`warning` 或 `off`。默认遵循 `.gitignore`。每个文件单独计算预算，按每 4 字节约 1 个 token 估算。实际用量取决于模型和加载的文件。

## 在拉取请求中运行检查

将以下工作流保存为项目中的 `.github/workflows/agent-doctor.yml`。

```yaml
name: Agent Doctor
on: [pull_request]
permissions:
  contents: read
jobs:
  audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          persist-credentials: false
      - uses: settavut/agentfile-doctor@v0.5.0
        with:
          strict: true
```

如果项目已有历史问题，可以先在审核过的版本上保存基线，修改后再进行比较。把基线提交到 Git 前，请检查是否含有私有信息。

```sh
npx agentfile-doctor . --save-baseline before.json
npx agentfile-doctor . --baseline before.json --strict
```

要让工作流使用基线，请在 `with` 下添加 `baseline: before.json`。退出码 `0` 表示检查通过或基线已保存，`1` 表示发现错误（使用 `--strict` 时也包括警告），`2` 表示参数或文件操作出错。

## 检查范围与实测结果

没有可用指令的项目会返回 `score: null`。静态检查可以确认路径是否存在、脚本是否声明。命令能否成功执行仍需实际测试。

在[这项包含 100 个 TypeScript 项目的研究](benchmark/README.md)中，52 个项目的根目录有非空的普通 `AGENTS.md` 文件。其中 36 个项目共包含 516 处可检查的本地引用，全部能在对应提交中找到目标。重复引用按出现次数计算。

## 参与贡献

如遇误报或漏报，欢迎[提交最小复现示例](https://github.com/settavut/agentfile-doctor/issues/new/choose)，注明版本和预期结果。请使用虚构数据，移除凭据、私有路径和配置值。

[完整 CLI 选项](README.md#cli) · [贡献指南](CONTRIBUTING.md) · [路线图](ROADMAP.md) · [安全问题报告](SECURITY.md) · [MIT 许可证](LICENSE)
