# dsh-plugin-doctor

**DeepSeek Harness** 插件的离线一致性检查工具。

它检查宿主和插件市场真正会看的东西——`dsh` 清单、cordis bundle patch、宿主/peer 契约、插件图标，以及 `npm publish` 实际会打包的文件集——并且是在用户**安装之前**就检查。

```console
$ node src/cli.js
dsh-plugin-doctor 0.1.0
target my-plugin@0.4.1  /home/me/my-plugin
host   DSH 0.2.0-rc.2 (runtime)
pack   files allowlist, 12 files

error dsh/bundle-patch-loads-package cordis.patch.yml
      cordis.patch.yml inserts "someone-elses-plugin" but never "my-plugin"
      hint: A bundle patch should insert its own package name so the loader imports this plugin.

warn  files/required-artifacts-shipped package.json
      client entry "lib/client.js" is missing from the published tarball
      hint: Add it (or its directory) to `files`.
      fixable: add "lib/client.js" to files (run with --fix)

✖ blocking problems found  1 error · 1 warning  (11ms, 43 rules)
```

零运行时依赖、不联网、无遥测。Node ≥ 22.12。

---

## 为什么需要它

一个 DeepSeek Harness 插件本质上是"带一点点额外契约的 npm 包"：`package.json` 里有 `dsh` 段，一个 cordis patch 层，可能还有一个浏览器端，宿主包声明为 peer，以及一个市场用来生成兼容性标记的 `engines.dsh` 版本要求。

插件市场已经在**安装之后**做检查了：patch 能否解析、client 入口是否可解析、peer 范围是否匹配当前宿主。但**发布侧**一直没人检查：

- 工作树是完整的，但 `files` 白名单悄悄漏掉了 `cordis.patch.yml`——本机一切正常，别人装上就是坏的；
- 用 `prepare` 做构建，git 或本地安装时可能拿到半成品；
- `@deepseek-ai/cordis` 被写进了 `dependencies`，插件于是拥有一个宿主并不拥有的第二个 cordis 实例；
- 没有声明 `engines.dsh`，市场只能显示"兼容性未知"，并且会把它从"仅兼容"筛选里隐藏掉。

这些问题在别人真正安装之前都是看不见的。本工具补的就是这段缺失的发布前检查。

它刻意定位为市场安装期检查的**补充**，而不是替代：市场看到一个已安装的 profile，本工具看到一个尚未发布的包。

## 真实插件上的检查结果

对作者机器上已安装的插件运行，宿主为 DSH `0.2.0-rc.2`（`dsh-plugin-doctor 0.1.0`，43 条规则）：

| 插件 | 版本 | error | warn | 主要发现 |
| --- | --- | --- | --- | --- |
| `dsh-pet` | 0.3.7 | 0 | 0 | 无——样本里声明最规范的插件 |
| `dshmarket` | 1.66.18 | 0 | 2 | `scripts.prepare` 在 git/file 安装时会执行；client 端未声明 `react` peer |
| `dsh-whale-widget` | 0.4.2 | 0 | 1 | 未声明 `engines.dsh`，目录只能显示兼容性未知 |
| `dsh-fish-boot` | 0.1.9 | 0 | 0 | 缺 `repository` / `homepage` / `bugs`，目录卡片没有源码链接 |
| `dsh-memory` | 0.1.0 | 0 | 1 | 声明了 `license: "MIT"`，但包内没有 LICENSE 文件 |

五个真实包零 error——其中包括一个同时带 `engines.dsh`、`dsh.compatibility.dshReleases` 兼容表和完整 peer 集合的插件。这就是精度上的承诺：写得规范的插件不会被误报，其他插件上的发现都可直接照做。

## 安装

从 clone 直接跑，或在 CI 里作为 GitHub Action 使用：

```bash
git clone https://github.com/X3304/dsh-plugin-doctor.git
cd dsh-plugin-doctor
node src/cli.js /path/to/your-plugin
```

这个包**没有 npm 入口**：npm 上的 `dsh-plugin-doctor` 名字已被另一个不相关的项目占用，
本 GitHub 仓库是唯一权威来源。CI 集成请用下面的 GitHub Action。

## 用法

```bash
node src/cli.js [directory] [options]
```

| 选项 | 作用 |
| --- | --- |
| `--json` | 在 stdout 输出机器可读报告 |
| `--format <pretty\|json\|github>` | 输出格式 |
| `--github` | GitHub Actions 注解 |
| `--fix` | 应用标记为 `fixable` 的安全改写 |
| `--strict` | warning 也视为不通过 |
| `--host-version <v>` | 针对指定 DSH 版本检查 |
| `--ignore <selectors>` | 跳过规则：`manifest/links`、`engines/*`，可重复 |
| `--only <selectors>` | 只运行这些规则 |
| `--list-rules` | 打印全部规则 id 与默认级别 |
| `--max-issues <n>` | 最多打印多少条 |
| `--quiet` | 只输出汇总行 |
| `--no-color` | 关闭 ANSI 颜色 |

### 退出码

| 码 | 含义 |
| --- | --- |
| `0` | 没有阻断性问题（warn / info 只是提示） |
| `1` | 至少一个 error；`--strict` 下 warning 也算 |
| `2` | 用法错误，或目标不是可读的包目录 |

### 宿主版本识别顺序

1. `--host-version`
2. `DSH_HOST_VERSION`
3. `$DSH_HOME/dsh-runtimes/*/runtime.json` 里的 `desktopVersion`
4. 都没有——跳过依赖宿主的规则，其余照常运行

识别到但无法解析的版本会被报告出来，而不会被拿来用，因此坏掉的版本标记不可能让检查悄悄通过。

### 配置

`package.json` 可以带一个 `dshPluginDoctor` 对象，把策略固定在仓库已有的文件里：

```json
{
  "dshPluginDoctor": {
    "ignore": ["manifest/links"],
    "severity": { "engines/host-mismatch": "warn" }
  }
}
```

## CI

仓库自带一个 composite GitHub Action：

```yaml
- uses: actions/checkout@v4
- uses: actions/setup-node@v4
  with:
    node-version: 22
- run: npm ci && npm run build
- uses: X3304/dsh-plugin-doctor@v0.1.0
  with:
    args: . --strict
```

它会在 PR 上打 `::error` / `::warning` 注解，让"`files` 白名单漏了 patch"这种问题在评审阶段就失败，而不是等到用户安装时才暴露。

其他 CI 同样可用：

```bash
node src/cli.js . --json > doctor.json
```

## 规则

全部 43 条规则见 [RULES.md](RULES.md)，该文件由规则注册表自动生成，不会与代码漂移。

| 规则族 | 数量 | 回答的问题 |
| --- | --- | --- |
| `manifest` | 9 | 这个包能否被发布、被收录？ |
| `dsh` | 11 | 宿主能否识别它、打上 patch、挂载它？ |
| `exports` | 5 | 安装后各入口能否解析到？ |
| `peers` | 4 | 它是否与宿主共用同一个 cordis / React 实例？ |
| `engines` | 3 | 它声称支持哪些 DSH 版本？ |
| `compat` | 2 | 它自己的兼容表是否与当前宿主矛盾？ |
| `icon` | 3 | 插件卡片图标是否可读、是否超限？ |
| `package` | 1 | 一次安装要付出多少体积代价？ |
| `files` | 5 | 每个运行时产物是否都在 tarball 里？ |

## 设计取舍

- **零运行时依赖。** 评判你发布物的工具本身不该增加你的发布体积。因此它自带精简版 semver 实现和块状 YAML 读取器。
- **"未知"不等于"通过"。** 读取器无法建模的范围或 YAML 结构，会被报告为无法解析，而不是近似成一个绿色勾。
- **唯一的写入只发生在 `--fix` 下的 `package.json`。** 修复被限制在可证明安全的改写（补 `"./package.json"` 到 exports、把运行时产物加入 `files`），不碰源码，不碰 patch YAML。
- **输出确定性。** 发现按级别、文件、行号、规则排序，CI diff 保持可读。

## 明确不做的事

边界写清楚本身就是契约的一部分：

- **不替代市场的安装期检查。** 它看不到解析后的 profile，也就无法知道实际装的是哪个版本的 `@deepseek-ai/dsh-session`。两者回答的是不同问题。
- **不真正启动插件。** `--host-version` 只把声明范围与给定版本做比较，不加载代码。
- **不建模全部 YAML 语法。** 锚点、别名、合并键、多行块标量会被报告为不支持，而不是猜测。
- **不做远程目录审计。** 面向社区目录的仓库级统计尚未实现；工具离线工作在你指定的目录上。

## 开发

```bash
npm test                 # 65 个测试，零依赖
npm run check            # 用参考插件自检
npm run docs:rules       # 从注册表重新生成 RULES.md
npm run check:docs       # RULES.md 过期则失败
```

[`test/fixtures/good-plugin`](test/fixtures/good-plugin) 是一个完整可用的参考插件（宿主端、客户端、bundle patch、图标、兼容表），同时作为 [RULES.md](RULES.md) 里的示例。

规则编写流程见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 兼容性

- Node `>= 22.12.0`（与 DSH 运行时一致的下限）
- 面向 DSH `0.2.x` 发布线的插件清单（`engines.dsh` 与 `dsh.compatibility.dshReleases` 在带预发布版本的情况下求值，与市场的发现检查保持一致）

## 许可证

[MIT](LICENSE)
