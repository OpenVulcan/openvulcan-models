# OpenVulcan Models

OpenVulcan 的供应商清单插件与模型目录。每家供应商维护一个 `providers/<id>.json`，可以包含多个服务入口。DSH 只安装 OpenVulcan 主插件。清单独立发布到 npm，更新无需修改主插件、登录凭据或 DSH 源码。

## 使用

打开 OpenVulcan 的「模型目录」可下载已安装清单的更新、安装新增的供应商或导入签名 JSON。主插件仅下载 npm 版本元数据中的清单，不运行下载包里的代码。首批提供 OpenAI ChatGPT 套餐。账号可用性、实时窗口和宿主协议支持仍由主插件核对。

也可使用 Node.js 24 及以上版本，在与 DSH 相同的用户环境执行以下命令。运行 npx 会执行所指的 npm 工具包，请确认包名与来源。

```sh
npx @openvulcan/models@latest list
npx @openvulcan/models@latest check
npx @openvulcan/models@latest update
npx @openvulcan/models@latest update openai
npx @openvulcan/models@latest download openai
npx @openvulcan/models@latest import ./openai-1.0.0.json
```

- `list` 展示随命令行发布的目录和已缓存的清单。`check` 验证在线目录，不安装供应商。`update` 更新 OpenAI 和已缓存的其他供应商，指定 ID 时只安装或更新该供应商。
- `download` 下载当前目录指定的供应商快照，写入当前目录，不覆盖已有文件。`import` 校验并安装该文件。两台机器之间只需传递这个 JSON。
- 缓存位于 `$DSH_HOME/cache/openvulcan/models/v1`，未设置时从 `~/.dsh` 开始。重新进入模型目录可读取外部命令写入的版本。

## 清单契约

| 字段 | 含义 |
| --- | --- |
| `schemaVersion` | 当前 JSON 结构版本为 1 |
| `version` | 单个供应商独立的三段数字版本 |
| `tool` | OpenVulcan 清单接口的版本范围，含上下界。`{"min":1}` 表示 1+，`{"min":1,"max":2}` 表示 1 到 2 |
| `entries[].binding` | `plugin` 对应主插件已实现的独立适配器，`native` 对应 DSH 注册的内置供应商。通过 `providerId` 精确匹配 |
| `entries[].models` | 模型 ID、名称、输入类型、推理档位、推荐与最大上下文窗口 |

首版只接入 `openai-responses.v1`。新增协议或独立适配器需要发布支持它的主插件。关联原生入口时，由用户显式操作补充模型。清单不接受密钥、URL、任意设置路径或代码。接口版本与 DSH 版本、OpenVulcan 主插件版本、供应商版本各自独立。旧工具遇到超出支持范围的清单会保留已安装的兼容版。

## 维护与发布

1. 使用 `npm ci` 安装校验依赖。修改对应 JSON 并提升该供应商版本，保持其他文件不变。运行 `npm test`。加入新供应商时确保文件名与 provider 一致，且服务入口绑定无冲突。下架模型时移除对应模型，整条线路停用时保留入口和空列表。
2. 设置 `OPENVULCAN_MODELS_KEY_FILE` 指向仓库外的发布私钥，默认使用 `~/.config/openvulcan-models/release.pem`。已有发布身份时请沿用原密钥。`npm run keygen` 只用于初始化新身份，公钥已经固定在主插件中。
3. 执行 `npm run sign -- YYYY.MM.DD.N`，使用实际日期和当日递增序号。执行 `npm run check` 和 `npm run pack:catalog`。目录版本映射为 npm 的 `YYYY.MMDD.N`，月份前导零去除。提交源清单、签名目录和公钥。不要提交私钥或构建目录。
4. 在相应的 `dist/vYYYY.MM.DD.N` 中先发布新增或有变化的供应商，再发布目录。未变化的供应商沿用旧 npm 包。首次发布示例如下。

```sh
npm publish ./openvulcan-models-openai-1.0.0.tgz --access public
npm publish ./openvulcan-models-2026.1226.2.tgz --access public
```

可加 `--dry-run` 做本地预检。签名文件 `openai-1.0.0.json` 可单独交付给离线用户。

## 完整性

`index.json` 的 Ed25519 签名覆盖移除 signature 后按原键顺序紧凑序列化的 JSON。每个 SHA-256 覆盖规范化为 LF 的供应商文件原始字节。npm 元数据中的 `openvulcanCatalog` 和 `openvulcanProvider` 使用字符串保留原始数据。客户端验证包身份、版本、签名、摘要和字段，再原子写入带版本的快照。较旧的目录、同版本变更和不受支持的清单不能替换有效版本。

`src/runtime.ts` 是 CLI 与主插件共享的读取器源码。主插件随版本固定经审核的副本，在线更新只接受数据。调整读取器或签名契约时同步主插件中的副本与测试。
