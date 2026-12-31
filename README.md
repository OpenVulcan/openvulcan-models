# OpenVulcan Models

OpenVulcan 的供应商清单插件与模型目录。每家供应商维护一个 `providers/<id>.json`，可以包含多个服务入口。DSH 只安装 OpenVulcan 主插件。清单独立发布到 npm，更新无需修改主插件、登录凭据或 DSH 源码。

## 模型定价

[独立定价目录](pricing/README.md) 按模型原厂维护版本、别名、服务档位与价格。它与供应商目录共用发布公钥，使用独立签名、版本和 npm 包 `@openvulcan/model-prices`。[多模态定价](pricing/media/catalog.json) 单列计费单位与适用条件，和文本目录分别签名，随同一价格包更新。更新价格无需重签或重发供应商目录。包含价格的完整本地校验和打包分别用 `npm run check` 与 `npm run pack:catalog`。

## 使用

打开 OpenVulcan 的「模型目录」可下载已安装清单的更新、安装新增的供应商或导入签名 JSON。主插件仅下载 npm 版本元数据中的清单，不运行下载包里的代码。OpenAI 清单分别提供 ChatGPT 套餐对话模型和官方 API 图片模型。账号可用性、实时窗口和宿主协议支持仍由主插件核对。

主包为 `openvulcan-models`，兼容包 `@openvulcan/models` 保持同版。两者共用签名目录、缓存和 `@openvulcan/models-<id>` 供应商包。

也可使用 Node.js 24 及以上版本，在与 DSH 相同的用户环境执行以下命令。运行 npx 会执行所指的 npm 工具包，请确认包名与来源。

```sh
npx openvulcan-models@latest list
npx openvulcan-models@latest check
npx openvulcan-models@latest update
npx openvulcan-models@latest update openai
npx openvulcan-models@latest download openai
npx openvulcan-models@latest import ./openai-1.2.0.json
```

- `list` 展示随命令行发布的目录和已缓存的清单。`check` 验证在线目录，不安装供应商。`update` 更新默认的 OpenAI、带用量查询的供应商和已缓存的其他供应商，指定 ID 时只安装或更新该供应商。
- `download` 下载当前目录指定的供应商快照，写入当前目录，不覆盖已有文件。`import` 校验并安装该文件。两台机器之间只需传递这个 JSON。
- 缓存按接口等级隔离。等级 14 使用 `$DSH_HOME/cache/openvulcan/models/v14`，保留旧版目录。未设置 `DSH_HOME` 时从 `~/.dsh` 开始。相同接口等级的主插件和命令行共享缓存。

## 清单契约

| 字段 | 含义 |
| --- | --- |
| `schemaVersion` | 当前 JSON 结构版本为 1 |
| `version` | 单个供应商独立的三段数字版本 |
| `tool` | OpenVulcan 清单接口的版本范围，含上下界。`{"min":1}` 表示 1+，`{"min":1,"max":2}` 表示 1 到 2 |
| `entries[].binding` | `plugin` 对应主插件已实现的独立适配器，`native` 对应 DSH 注册的内置供应商。通过 `providerId` 精确匹配 |
| `entries[].models` | 模型 ID、名称、输入类型、推理档位、推荐与最大上下文窗口 |
| `images` | 可选的图片入口，仅 `openai` 可声明。使用 `openai-images.v1`，绑定 DSH 的 `native/openai` |
| `images.models` | 图片模型 ID、名称、操作、质量、输出格式、编辑参考图上限、遮罩、标注层及可选复杂度 |
| `images.prices` | 可选的费率表。按 ID 绑定直连 Images API 标准费率，单位为美元 / 百万 token，最多三位小数 |
| `images.models[].price` | 可选的费率 ID。模型必须显式引用，未配置时费用未知 |
| `media[]` | 接口 6 新增。按供应商入口声明模型、操作和计费类型。支持 OpenAI 语音转写和 MiniMax 看图、生图、视频、语音、搜索。接口 7 增加 Tavily 搜索和抓取，接口 8 增加 StepAudio 音频理解、语音合成和转写 |
| `entries[].models[].api` | 接口 6 的 `pi-ai.v1` 入口逐模型声明 Chat Completions、Responses、Anthropic Messages 或 Google Generative AI 协议。只在有依据时指定输出上限 |
| `usage[]` | 接口 5 新增。每个受支持的原生或插件服务入口一条，只有用量扩展的供应商可将 `entries` 设为空数组 |

当前接口等级为 14，仍可读取等级 1 至 13 的兼容清单。图片入口要求等级 2，图片定价要求等级 3。旧插件会保留已安装的兼容版。接口等级与 DSH 版本、OpenVulcan 主插件版本、供应商版本各自独立。

### 接口 14 的模型能力、验证记录与套餐

所有供应商共用以下字段。使用时将 `tool.min` 设为 14。以 [OpenDesign 清单](providers/open-design.json) 为例，更新时编辑供应商 JSON，按常规流程升版签名。凭据、请求地址、协议适配和账号授权判断保留在宿主侧。

| 字段 | 用途 |
| --- | --- |
| `entries[].models[].capabilities.thinking` | Anthropic Messages 默认采用 `adaptive` 或 `budget`，手动设置优先 |
| `capabilities.inputs[]` | 用 `kind` 和 `formats` 指明图片、音频、文件或视频输入及允许的格式 |
| `inputs[].checks[]` | 保存实测协议、格式、日期、方法、结果和上游错误状态码。方法包括有序数字、语音口令和图形识别 |
| `media[].models[].billing` | 套餐、按量或两者均可。最终以当前入口和凭据为准 |
| `media[].models[].generation` | 生成规格包括分辨率、比例、时长和首帧策略。图片生成与编辑使用账号实时返回的规格组合，视频取清单和账号的交集 |
| `plans.credits` | 描述共享额度、仅含基础额度的套餐、用尽后的扣费方式及直接消耗高级额度的模型系列 |
| `generation.offer` → `plans.offers[].id` | 复用各档活动规格。活动上限独立于模型技术限制，不能授权调用或保证免费 |

同一模型按输入类型和协议检查。每种格式取最近一次记录，任一格式失败都会暂停该线路的对应能力，须在相同协议和格式复测通过才能恢复。没有实测结果的音频线路必须有账号授权，且只作标有「未验证」的外部候选。直传还要求通过实测并由用户在对应账号和模型上开启。

视频首帧策略 `advertised` 需要账号明确列出首帧角色。`allowMissingRole` 仅在账号支持图片输入且缺少角色字段时补充许可，不能覆盖明确拒绝。省略策略时不提供首帧。

### OpenDesign 入口

OpenDesign API 和 Account 共用签名清单。每个账号用自己的推理凭据查询 `GET https://amr-link.open-design.ai/v1/models`，只开放对应类型且已启用的模型。不要加 `?all=true`，也不要用 Key 名称、套餐名或余额推断权限。对话按模型的 `api` 声明路由。当前 Claude 走 Anthropic Messages，GPT 走 OpenAI Responses，其余走 Chat Completions。手动添加的模型同样受账号权限限制。

图片与视频单独列入 `media`，默认不对 AI 开启。`generation` 中的分辨率、宽高比和视频时长来自官方 API 规格，例如 [Nano Banana 3](https://router.open-design.ai/zh/models/nano-banana-3/)、[Seedream 5.5](https://router.open-design.ai/zh/models/seedream-5-5/)、[HappyWan](https://router.open-design.ai/zh/models/happywan/) 和 [MAGI-2](https://router.open-design.ai/zh/models/magi-2/)。[套餐活动](https://open-design.ai/zh/model-credits/)有独立的有效期和规格上限，超出可能消耗旗舰额度。账号可调用某个模型不代表免费。

### 接口 12 的 Step Plan 语音

[中国套餐](https://platform.stepfun.com/docs/zh/announcements/step-plan-stepaudio-3)与[国际套餐](https://platform.stepfun.ai/docs/en/announcements/step-plan-stepaudio-3)通过各自的套餐地址调用 StepAudio 3 Chat、TTS 和 ASR Max。中国入口还支持 Gen 和[流式转写 ASR](https://platform.stepfun.com/docs/zh/api-reference/audio/asr-sse)。旧客户端保持原清单，不切换为按量调用。

MiniMax 语音按 HD 和 Turbo 分列。原先选择未指定档位的语音模型时，需重新指定档位。Kimi Code 和 Command Code 各自使用本入口的 K3.2 Flash 标识。Command Code 旧账号的 K2.6 暂时保留，公开清单缺项不足以判定已下线。

### 接口 11 的阿里云百炼 Model Studio

`modelstudio` 是中国北京的按量付费入口，每个账号绑定自己的[业务空间](https://help.aliyun.com/zh/model-studio/obtain-the-app-id-and-workspace-id)和 API Key。维护时核对[地域与接入点](https://help.aliyun.com/zh/model-studio/regions)和[下线公告](https://help.aliyun.com/zh/model-studio/model-depreciation)，排除已下线和已公布下线计划的模型。

- `entries[].models` 收录 Qwen 3.8 及以上对话模型。
- `media[]` 声明图像、视频、语音、[场景声音生成](https://help.aliyun.com/zh/model-studio/audio-generation-api)、[音乐生成](https://help.aliyun.com/zh/model-studio/happyshrimp-music-generation-api-reference)和 [Tripo 3D](https://help.aliyun.com/zh/model-studio/tripo-3d-generation-api-reference)。AI 调用由用户在宿主中手动开启。
- `utilities[]` 只声明 `id`、`name` 和 `kind`。向量、重排和决策按各自的专用协议供应用直接选择，不进入对话和 AI 工具列表。宿主按选中的入口、账号和模型发送请求。

### 接口 10 的基元律动

基元律动（Token Rhythm）使用独立 API Key。按[公开目录](https://tokenrhythm.studio/api/models)中的 `type` 和 OpenAI 协议能力筛选可用的流式工具对话模型，保留测试标记、上下文、已公布的输出上限、图片输入和推理档位。更新时按[接口文档](https://tokenrhythm.studio/docs/api-integration)分别核对文生图、文生视频请求与异步查询。决策和向量模型使用独立协议，不进入对话清单。

### 接口 9 的百炼 Token Plan

按[团队版](https://www.alibabacloud.com/help/en/model-studio/token-plan-team-overview)与[个人版](https://www.alibabacloud.com/help/en/model-studio/token-plan-personal-overview)分别核对中国、国际四个原生入口。模型参数参考 DSH 的 pi-ai 目录和[千问 4 规格](https://help.aliyun.com/zh/model-studio/qwen4-35b-a3b)。每个入口单独声明[图像](https://help.aliyun.com/zh/model-studio/token-plan-image-generation)、[视频](https://help.aliyun.com/zh/model-studio/token-plan-video-generation)、[语音识别](https://help.aliyun.com/zh/model-studio/token-plan-speech-recognition)和[语音合成](https://help.aliyun.com/zh/model-studio/token-plan-speech-synthesis)。仅团队版提供 Qwen Image 2.0 系列。地址和凭据由插件按区域绑定，清单只声明受支持的模型和能力。

四个入口都只列出可直接指定的对话模型，个人版 16 个，团队版 24 个。自动路由 `auto` 不收录。

### 接口 7 的网页能力

Tavily 使用同一账号，分别声明 [Search](https://docs.tavily.com/documentation/api-reference/endpoint/search)（操作 `search`，ID `search`）与 [Extract](https://docs.tavily.com/documentation/api-reference/endpoint/extract)（操作 `fetch`，ID `extract`），计费类型为 `api`。接口 7 的宿主负责固定目标地址与返回结构，清单不能改写 URL、请求头或鉴权。两项默认关闭，分别在 DSH 原生的网页搜索和获取菜单选择账号。

### 接口 6 的数据来源

OpenCode Go 采用官方推理目录的聊天模型，排除分类和嵌入。原生混合协议入口只补缺失项。CommandCode 的公开目录可用于检查模型和协议，套餐可用性仍由服务端决定。OpenDesign 对话参数以授权目录为准，保留 Vulcan Code 在 Chat Completions 上实测通过的 MiniMax M4 图片输入能力，尽管目录只标注了文本。MiniMax、StepFun 以已有协议适配和可核实的模型参数为准。

目录 `2026.12.28.5` 将 MiniMax 更新到 `1.1.1`。中国和国际订阅入口不再补充 `MiniMax-M3`，保留 M3.1 Flash。宿主按量 API 的 M3 不受影响。

接口 8 增加 StepAudio。按 StepFun 入口分别核对[中国 API](https://platform.stepfun.com/docs/zh/guides/models/audio)、[国际 API](https://platform.stepfun.ai/docs/en/api-reference/audio/asr-sse)、[中国套餐](https://platform.stepfun.com/docs/zh/step-plan/integrations/audio-api)与[国际套餐](https://platform.stepfun.ai/docs/en/step-plan/overview)。语音合成、转写和音频理解只能绑定清单中同名的插件入口。DeepSeek V4.1 Flash 使用 Chat Completions 的图文输入和官方思考档位，套餐月度上限以 [Step Plan 说明](https://platform.stepfun.com/docs/zh/step-plan/overview)为准。

接口 6 增加 Step Plan、CommandCode、OpenDesign Account 和 Tavily 用量。OpenDesign 的管理授权与推理授权隔离。供应商的认证、固定域名、多步查询和响应解析在主插件实现。Tavily 的用量读取路径限定为 `/usage`。新增媒体模型默认关闭，用户自行选择原生语音与搜索服务。

### 用量卡和会话底栏

同一品牌复用一份清单，例如 `providers/minimax.json` 分别绑定国际版和国内版。仅提供用量扩展不会添加或启用对话模型。用户仍在 DSH 配置账号。

| 字段 | 作用 |
| --- | --- |
| `providerId` 和 `protocol` | 按原生线路和受支持的响应协议精确绑定，清单不能选择其他品牌的授权或域名 |
| `path` | 官方 API 指定范围内的相对读取路径。只允许 GET，禁止查询串、跳转、跨域和自定义请求头 |
| `card` | `windows` 显示各周期额度和重置时间，`balance` 按原币种展示余额 |
| `bar` | `primary` 取第一个窗口，`tightest` 取可用窗口中的最低剩余百分比，`model` 先按模型名匹配再看指定的通用额度，`balance` 显示余额，`off` 关闭底栏用量 |
| `bucket` | 可选额度名称。用于限定计算范围，防止视频额度或附加服务限制替代对话额度 |
| `refreshSeconds` | 自动刷新间隔，范围为 60 到 86400 秒，可单独调整各条线路 |

更新已有协议时，编辑对应供应商文件、提升该文件的版本号，再签名和发布。主插件自动加载兼容版本。新鉴权方式或响应结构需要在主插件实现并验证，清单不能注入代码或密钥。

OpenAI 1.3.0 起使用等级 4。对话模型必须提供 `maxOutputTokens`。ChatGPT 套餐还需提供 `responsesFeatures`，只可选用 Schema 中的协议能力，空数组表示基础协议。不接受请求地址、认证或任意请求参数。空推理档位数组表示不支持推理，支持关闭推理的模型在其他档位外增加 `none`。现有九个模型的输出限制、关闭推理支持和协议特性按 pi-ai 1.10.0 已有配置迁移。新增同协议模型只需补全声明、递增版本并签名。模型仍须出现在账号可见列表内，清单不授予权限。

费率的 `asOf` 使用核对日期，`textInput`、`imageInput`、`imageOutput` 分别对应文本输入、图片输入和图片输出。仅按实际返回的 token 明细估算单次费用。缺少必要用量或费率时不得当作免费。2026-12-26 核对了 [官方标准价格](https://developers.openai.com/api/docs/pricing#images)、[GPT Image 2.5 价格](https://developers.openai.com/api/docs/models/gpt-image-2.5-flare) 和 [图片调用计费说明](https://developers.openai.com/api/docs/guides/image-generation#cached-input-pricing)。调价时修改费率和日期，必要时拆分费率 ID，再升级清单并签名。不要将 Batch 折扣或 Responses 工具的缓存优惠套用于此接口。

OpenAI 对话入口使用 `openai-responses.v1`。`gpt-image-*` 只进入图片清单，变更记录按 `images/<模型 ID>` 显示。图片操作可选生成和编辑，输出支持 PNG、JPEG 和 WebP。`maxImages` 表示编辑时可传入的参考图上限，范围为 1 至 16。仅支持生成时填 0，并关闭遮罩和标注层。下架全部图片模型可保留空列表。

新增协议或独立适配器需要发布支持它的主插件。兼容的维护入口会自动补齐新增的对话模型，保留用户的关闭选择。手动管理模型请前往「供应商与模型」。清单不接受密钥、URL、任意请求参数、设置路径或代码。

## 维护与发布

1. 使用 `npm ci` 安装校验依赖。修改对应 JSON 并提升该供应商版本，保持其他文件不变。运行 `npm test`。加入新供应商时确保文件名与 provider 一致，且服务入口绑定无冲突。下架模型时移除对应模型，整条线路停用时保留入口和空列表。
2. 设置 `OPENVULCAN_MODELS_KEY_FILE` 指向仓库外的发布私钥，默认使用 `~/.config/openvulcan-models/release.pem`。已有发布身份时请沿用原密钥。`npm run keygen` 只用于初始化新身份，公钥已经固定在主插件中。
3. 执行 `npm run sign -- YYYY.MM.DD.N`，使用实际日期和当日递增序号。执行 `npm run check` 和 `npm run pack:catalog`。目录版本映射为 npm 的 `YYYY.MMDD.N`，月份前导零去除。提交源清单、签名目录和公钥。不要提交私钥或构建目录。
4. 在相应的 `dist/vYYYY.MM.DD.N` 中先发布新增或有变化的供应商。等待公开版本可匿名下载并校验与本地包一致后，再发布目录。未变化的供应商沿用旧 npm 包。以下命令以 OpenAI 1.2.0 为例。

```sh
npm publish ./openvulcan-models-openai-1.2.0.tgz --access public
npm publish ./openvulcan-models-2026.1226.4.tgz --access public
npm publish ./compat/openvulcan-models-2026.1226.4.tgz --access public
```

npm 接收包后可能仍在处理。确认 `latest` 指向正式目录版本后，在空的临时 `DSH_HOME` 中运行 `npx openvulcan-models@latest update openai`，检查目录版本、供应商版本和签名校验结果。目录或指定供应商版本返回 404 时，`issue` 分别为 `catalogMissing` 或 `providerMissing`。401 和 403 对应 `registryDenied`，网络或服务不可用对应 `offline`。更新失败会保留已通过校验的本地清单。

可加 `--dry-run` 做本地预检。签名文件 `openai-1.2.0.json` 可单独交付给离线用户。

## 完整性

目录自 `2026.12.27.2` 起下架 NODEAI。读取器保留旧索引的签名校验，跳过已下架的供应商缓存。其他供应商仍然必须存在且不得降级。

`index.json` 的 Ed25519 签名覆盖移除 signature 后按原键顺序紧凑序列化的 JSON。每个 SHA-256 覆盖规范化为 LF 的供应商文件原始字节。npm 元数据中的 `openvulcanCatalog` 和 `openvulcanProvider` 使用字符串保留原始数据。客户端验证包身份、版本、签名、摘要和字段，再原子写入带版本的快照。较旧的目录、同版本变更和不受支持的清单不能替换有效版本。

`src/runtime.ts` 是 CLI 与主插件共享的读取器源码。主插件随版本固定经审核的副本，在线更新只接受数据。调整读取器或签名契约时同步主插件中的副本与测试。
