# 模型定价目录

[定价数据](catalog.json) 只记录模型发布方公开的 API 单价。入口和渠道的模型清单用于发现别名，不作为价格来源。每个费率的 `url` 指向原厂证据。发布前人工复核价格、上下文门槛、币种与优惠期限。缺少可核对的原厂完整费率的型号记在 [待核实列表](pending.json)，不参与定价，也不随包上传。

## 旧型号的核实记录

2026-12-31 复核。下表记录历史查询线索，单位均为每百万 Token。原厂已下线的型号仍可能出现在历史请求里。表中的第三方记录仅供核对，构建和计费均不读取。

| 型号 | 原厂确认 | 历史记录（新增输入 / 输出 / 缓存读 / 缓存写） |
| --- | --- | --- |
| MiniMax M2.5 | [中文发布公告](https://www.minimax.cn/news/minimax-m25)给出的快速版为 USD 0.30 / 2.40，普通版只明确输出减半。普通版的输入与缓存价格仍缺原始价目表。 | [models.dev](https://github.com/anomalyco/models.dev/blob/dev/providers/minimax/models/MiniMax-M2.5.toml) 及 [GenAI Prices](https://github.com/pydantic/genai-prices/blob/main/prices/providers/minimax.yml) 均记录 USD 0.30 / 1.20 / 0.03 / 0.375 |
| MiniMax M2.7 | [原厂退役公告](https://platform.minimax.io/docs/faq/models)确认 M2.5 和 M2.7 按量 API 于 2026-11-18 下线。套餐另有重定向规则，不能按旧型号名称推断实际计费。 | [models.dev](https://github.com/anomalyco/models.dev/blob/dev/providers/minimax/models/MiniMax-M2.7.toml) 及 [GenAI Prices](https://github.com/pydantic/genai-prices/blob/main/prices/providers/minimax.yml) 均记录 USD 0.30 / 1.20 / 0.06 / 0.375 |
| Kimi K2.5 | [官方更新记录](https://platform.kimi.com/docs/changelog)确认 2026 年 8 月国内外下线。原定价子页已跳转到模型列表。 | [GenAI Prices](https://github.com/pydantic/genai-prices/blob/main/prices/providers/moonshotai.yml) 记录 USD 0.60 / 3.00 / 0.10 / 未列，[中文文档存档](https://github.com/hkai-ai/LLM_OFFICIAL_DOCUMENTATION/blob/main/moonshot/pricing.md) 记录 CNY 4 / 21 / 0.70 / 未列 |

若取得原厂历史价目表，按适用的入口、币种和生效区间补录，核对普通版和高速版的独立费率，再从待核实列表移除。缺少记录的字段不按免费处理。

其余三项也保留单独的核实依据。

- [GPT-5.3-Codex-Spark](https://openai.com/index/introducing-gpt-5-3-codex-spark/) 发布时为研究预览。[OpenAI API 定价页](https://developers.openai.com/api/docs/pricing)未列该型号的独立计费项，不沿用 GPT-5.3-Codex 费率。
- [Grok Build 0.1](https://docs.grok.com/developers/release-notes) 于 2026-11-19 终止服务。发布记录没有给出完整历史单价。
- [Nemotron 3.5 Super VL](https://build.nvidia.com/nvidia/nemotron-3.5-super-vl-120b-a12b) 有原厂模型和部署文档，尚未确认原厂公开按 Token 收费标准。不套用第三方托管服务价格。

## 匹配和计费规则

- 模型用稳定的 `id` 标识。`aliases` 全局有效，`serviceAliases` 仅用于指定入口的短名称或特有名称。`legacy` 仅兼容旧版手选的价格记录。不得把不同价格的版本合并为别名。
- `offers` 按实际服务档位和请求时间选择。标准、高速和超高速分别用 `standard`、`fast`、`ultrafast`。Priority 按 Fast 处理，思考强度不决定价格。独立定价的 Highspeed 模型使用自己的 ID。
- `services` 只对列出的原厂服务入口生效，优先于同一档位的通用费率。`from` 和 `until` 是 Unix 毫秒，含起点不含终点。公告写明时区时按公告转换，只有日期且没有时区时用 UTC 零点。无生效起点的条目用作更早请求的参考估价，不保证重现历史账单。
- 单价按每百万 Token、原厂币种列出。`rates` 顺序为新增输入、输出、缓存读取、缓存写入。`0` 表示免费，`null` 表示无单一适用价。按时长收费的缓存写入在 `writeByTTL` 中保留各时长的原价。DSH 用量统计有 `5m` 价时默认用它估算，`1h` 价仅供参考。缺少 `5m` 价时不改用其他时长。
- `above` 为严格大于的输入门槛。输入总量包括新增、缓存读取和缓存写入，切档后整次请求使用同一档。`maxPrompt` 是含端点的适用上限。缺失适用费率时标为未计价，保留 Token 统计。
- `offset` 为 UTC 偏移分钟，`days` 中周日为 0。时段以当地零点后的分钟表示，含起点不含终点。DeepSeek 使用每周重复的北京时间高峰，按产品约定忽略法定节假日和调休，不随转售渠道更改日历。

### 版本与渠道映射

原厂复用短名称时，保留能区分版本的入口全名。OpenRouter 的 `tencent/hy4-flash` 指向[初版 Hy4 Flash](https://hy.tencent.com/research/hy4-flash)，[腾讯云当前短名称](https://cloud.tencent.com/document/product/1823/130055)单独维护。DeepSeek 的 [1017 版本](https://api-docs.deepseek.com/news/news261017/)和 GPT-4o 2024-05-13 分开定价。其他快照只有核实同价后才可加入别名。新增未识别的日期后缀不得直接套用通用价格。

## 多模态定价

[多模态目录](media/catalog.json) 独立管理图像、视频、语音、向量、重排和工具等计费项。每个条目保留原厂依据 `urls`、带发布方的稳定 ID 和经核对的别名。同一短名不得指向不同计费条目。列入价格目录不代表宿主已能调用该模型。

- `rules` 先按请求时间和入口筛选，再按 `when` 区分模式、分辨率、片长、输入视频、参考音频、分层输出、像素或输入量。区间下界不含端点，上界含端点。匹配的专用入口优先。缺少必需条件或多条规则同时适用时不估价。
- `rates` 的 Token、计费字符和字节单价均以百万为基数。新增输入与缓存读取分开计量。图片张数、片段、秒、分钟、小时、积分及像素相关单位直接按标示单位计。不同单位只在分别计算金额后相加。按原厂规则维护整秒取整、免费输入图片数和最低费用。
- 执行记录按任务归并。提交、轮询和恢复共享一笔用量，结算使用提交时间。只有已完成且必需用量完整的按量请求才估价。套餐、用量缺失、缺少报价和原厂明确免费应分开处理。价格用于参考，合同价、套餐额度和未确认的限时折扣以实际账单为准。

### 适用范围

- 免费价必须声明适用服务。其他入口即使匹配相同模型，也只能使用该入口适用的费率。
- 音视频理解按 `when.action` 分开声明。与普通对话同价也要核对原厂的输入模态和计费单位。暂无法核实的动作只写入多模态目录的 `pending`，随签名分发，以便客户端标明未估价。仅有待核实动作的条目可不附价格链接。
- 入口专属费率优先于通用费率。同一优先级下，服务、有效期、动作和计费条件同时有交集时拒绝签名。时间区间左闭右开，像素和输入量区间左开右闭。
- 分别计算未命中输入和缓存读取。缺少命中单价或必要的分模态数量时保留用量，不返回部分金额。

## 更新与验证

1. 在仓库根目录修改数据，核实原文和别名，维护待核实列表。校验规则见 [pricing.ts](../src/pricing.ts)。
2. 沿用主仓库的发布密钥配置，运行 `npm run sign:prices -- YYYY.MM.DD.N`。每次修改递增独立版本，提交目录和签名，不提交私钥。
3. 运行 `npm test`、`npm run check:prices` 和 `npm run pack:prices`。产物位于 `dist/prices/vYYYY.MM.DD.N/`。npm 版本沿用模型目录的日期映射。
4. 在相邻的 DSH 插件仓库运行 `pnpm sync:prices` 更新内置数据和校验器。也可传入本仓库路径。主插件可离线构建，内置和下载的价格都由主插件固定公钥验证。

独立数据包的 `prices.json`、`media-prices.json` 分别对应 npm 元数据 `openvulcanPrices`、`openvulcanMediaPrices`。两个目录分别签名，版本与更新时间必须一致，成对校验并更新。主插件只读取元数据，拒绝无效签名、错误版本和回退，不执行远端脚本。签名覆盖去掉 `signature` 后按原字段顺序序列化的紧凑 JSON。
