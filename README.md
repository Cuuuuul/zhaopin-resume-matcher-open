<div align="center">

# 智联简历匹配助手

**在智联招聘企业端「人才管理 → 投递简历」页面里，把 JD 变成可打分的维度，逐份简历给分、给证据、给风险，然后只把该看的人给 HR 看。**

[![Manifest V3](https://img.shields.io/badge/Manifest-V3-4285F4?logo=googlechrome&logoColor=white)](https://developer.chrome.com/docs/extensions/develop/migrate/what-is-mv3)
[![Chrome 109+](https://img.shields.io/badge/Chrome-109%2B-34A853?logo=googlechrome&logoColor=white)](#兼容性)
[![version](https://img.shields.io/badge/version-0.6.0-2563eb)](智联简历匹配助手/manifest.json)
[![license](https://img.shields.io/badge/license-AGPL--3.0-orange)](LICENSE)
[![PRs welcome](https://img.shields.io/badge/PR-welcome-brightgreen)](#参与)

<a href="docs/images/insitu.png"><img src="docs/images/insitu.png" width="880" alt="在智联页面内的匹配面板"></a>

<sub>界面为真实扩展界面；截图中的候选人、岗位、简历均为虚构演示数据。</sub>

</div>

---

## 为什么做这个

招聘 HR 一天要过上百份简历。JD 里写着「B 端 SaaS」「数据分析」「跨部门推进」，但没人有时间把每份简历拆成这五项、逐项对照、算出谁值得面试。结果就是：**前 10 份看得很仔细，后面 90 份靠扫一眼**。

这个扩展把这一步搬进浏览器：

| | |
|---|---|
| **输入** | 岗位 JD + 智联列表页上的候选人卡片（可自动逐份点开抓完整简历） |
| **处理** | 大模型把 JD 拆成 4–6 个维度并配权重 → 每个候选人逐维度打 0–100 分并附简历依据 → 硬性条件（年龄/学历/城市/薪资/证书）不满足按条数封顶 |
| **输出** | 一张按匹配度排好序的表格：分数、判定、匹配点、不匹配点；可筛选、看详情、导出 Excel / 官方 PDF |

它**不是**自动投递工具：不投递、不打招呼、不群发，默认只读页面。

## 三步用起来

```text
① 加载扩展      ② 填一个模型 Key（可选）      ③ 在投递简历页点「开始筛选」
```

1. **加载扩展**（约 2 分钟）：`chrome://extensions/` →（或 `edge://extensions/`）→ 打开「开发者模式」→「加载解压缩的扩展」→ 选 `智联简历匹配助手/` 文件夹 → 回智联页面按 F5。
2. **配置模型**（可选，不填也能用，但只有关键词粗筛）：浮层右上角 ⚙ → 选预设 → 粘贴你自己的 API Key →「测试连接」→ 保存。预设见[下表](#模型预设)。
3. **开始筛选**：进入「人才管理 → 投递简历」→ 右下角点「简历匹配」→ 选岗位 → 点「开始筛选」。

更细的安装、岗位校准、浮层按钮说明在 [`智联简历匹配助手/README.md`](智联简历匹配助手/README.md)，解压版用户看 [`INSTALL.txt`](INSTALL.txt)。

## 界面

<table>
<tr>
<td width="50%"><a href="docs/images/panel.png"><img src="docs/images/panel.png" alt="匹配结果列表"></a></td>
<td width="50%"><a href="docs/images/detail.png"><img src="docs/images/detail.png" alt="候选人详情"></a></td>
</tr>
<tr>
<td><b>结果列表</b>：匹配度/判定/匹配点/不匹配点一屏看完，可按判定筛选、按姓名或公司搜索，勾选后导出 Excel、官方 PDF 或批量标记「不合适」。</td>
<td><b>候选人详情</b>：维度评分条 + 每条评分的简历依据 + 风险点 + 建议面试追问，判断依据可追溯，不是一个黑箱分数。</td>
</tr>
<tr>
<td colspan="2"><a href="docs/images/options.png"><img src="docs/images/options.png" alt="设置页"></a></td>
</tr>
<tr>
<td colspan="2"><b>设置页</b>：模型预设与连通性测试、岗位 JD 与硬性门槛（年龄/学历/院校/年限/薪资/证书）、配置备份导入导出。每个岗位一套标准，互不干扰。</td>
</tr>
</table>

## 评分怎么算

1. **岗位画像**：JD 交给模型，拆成 4–6 个维度（职责范围、专业能力、行业匹配、体系信息化…）并给出权重，同时抽出硬性门槛。结果本地缓存，JD 不变就不重复解析。
2. **逐维度打分**：每个候选人对照画像逐项 0–100 分并附简历依据，再给综合分。没有证据的维度给 50 分并标注「简历未体现」——**不猜**。
3. **硬伤封顶**：年龄、学历、城市、薪资、证书不满足时按条数封顶（1 条 ≤75、2 条 ≤65、3 条以上 ≤55），并写进「不匹配点」。
4. **规则分只作参考**：关键词覆盖率仍会算，但只显示在详情里，不再拉低大模型分。

判定线：**强推 ≥80 / 可聊 68–79 / 备选 55–67 / 不匹配 <55**。硬性条件不符直接单独判定，不占用面试资源。

> 读详情可关。关掉只按列表摘要评分（快但粗）；开着会逐份点开简历，随机停顿 0.5–1.2 秒，连续 3 人打不开自动停止并保留已有结果。

## 功能清单

| 能力 | 说明 |
|---|---|
| 岗位画像 | JD → 维度 + 权重 + 硬性门槛，可在「岗位画像」里查看和重新解析 |
| 批量读详情 | 自动逐份打开简历抓完整正文，列表摘要不再参与最终判断 |
| 硬条件前置过滤 | 年龄/学历/院校/年限/薪资不达标的人直接淘汰，不点详情、不消耗模型额度 |
| 只抓未看过 | 跳过智联已标记「看过」的候选人，翻页后可继续累加 |
| 排序与筛选 | 按匹配度排序，按判定筛选，按姓名/院校/公司/关键词搜索 |
| 导出 Excel | 零依赖 xlsx，含维度得分、匹配点、不匹配点、建议 |
| 导出官方 PDF | 走智联自己的「存至本地 → pdf → 保存」批量下载勾选的简历 |
| 批量不合适 | 二次确认后把勾选的候选人标记为不合适（会改变智联上的状态，慎用） |
| 诊断 | 一键导出诊断 JSON，页面改版导致识别失败时提 Issue 用 |
| 多岗位并存 | 一岗一套 JD 与门槛，结果按岗位分别保存，切换岗位自动恢复上次结果 |
| 模型兼容 | OpenAI 兼容接口即可；内置智谱、硅基流动、DeepSeek、火山方舟预设，429 自动退避重试 |

### 模型预设

| 预设 | 接口地址 | 模型名 | 说明 |
|---|---|---|---|
| 智谱 GLM-4.7-Flash | `https://open.bigmodel.cn/api/paas/v4` | `glm-4.7-flash` | 免费，偶尔 429 |
| 硅基流动 | `https://api.siliconflow.cn/v1` | `THUDM/GLM-Z1-9B-0414` | 免费小模型 |
| DeepSeek | `https://api.deepseek.com` | `deepseek-chat` | 付费但便宜稳定 |
| 火山方舟 | `https://ark.cn-beijing.volces.com/api/v3` | 接入点 ID（`ep-...`） | 需先在方舟创建接入点 |

并发建议保持 2；不限速的接口可调高，遇到 429 扩展会自动退避重试两次。

## 隐私与边界

- **Key 只在本机**：配置存在 `chrome.storage.local`，不上传任何自有服务器；简历文本只发往**你自己配置**的模型接口。
- **只读、不投递**：只做只读点击（切岗位筛选、打开简历详情）和页面内容读取，不投递、不打招呼、不群发。
- **状态变更要确认**：「导出 PDF」调用智联官方下载；「批量不合适」会改变候选人状态，执行前二次确认。
- **无遥测**：不收集、不上报任何使用数据。
- **节奏可控**：读详情有随机停顿，建议一次几十人、分批跑，不要高频刷新。
- **个人信息合规**：简历属于个人信息，请确认你在**有合法处理依据**（招聘场景下的候选人授权、企业 HR 职责等）的前提下使用，并留意你所配置模型服务商的数据政策。

## 常见问题

<details>
<summary><b>点「开始筛选」一直不出分？</b></summary>

去设置页点「测试连接」：401 是 Key 错，404 是地址或模型名错，429 是限流（把并发降到 1 或换预设）。不填 Key 时只会做关键词粗筛。
</details>

<details>
<summary><b>识别不到候选人？</b></summary>

确认当前在「人才管理 → 投递简历」**列表页**而不是详情页。仍然不行就点浮层里的「诊断」，把下载的 JSON 附到 Issue 里——智联改版后需要按真实 DOM 收紧选择器。
</details>

<details>
<summary><b>自动读详情一直失败？</b></summary>

先手动点开一个人的简历，确认页面能正常打开。如果提示「连续 3 人没打开详情」，同样用「诊断」JSON 反馈；期间可以先关掉「自动读详情」，按列表摘要评分。
</details>

<details>
<summary><b>分数看起来不准？</b></summary>

看详情里的「全文 / 摘要」标签。标「摘要」的人只用了列表信息；点开简历后按「读取当前简历」补全文再重跑，分数会明显更准。
</details>

<details>
<summary><b>为什么只处理了当前页 20 来人？</b></summary>

扩展只处理当前页渲染出的候选人。翻到下一页再点一次「开始筛选」，新人会累加，已评分的人不会重复调用模型。
</details>

## 目录结构

```text
zhaopin-resume-matcher-open/
├─ 智联简历匹配助手/          扩展本体（加载这个文件夹）
│  ├─ manifest.json           MV3 清单（权限只有 storage / scripting）
│  ├─ background.js           跨 frame 扫描、模型代理（429 重试）、缓存
│  ├─ content/
│  │  ├─ extract.js           自适应提取：候选人卡片 / 简历详情 / 岗位 / 诊断
│  │  └─ panel.js             浮层：筛选、画像、维度评分、排序、详情、导出
│  ├─ lib/                    presets / rules（提示词与评分）/ xlsx（零依赖导出）
│  ├─ options/                设置页
│  └─ icons/                  扩展图标
├─ docs/images/               README 截图
├─ INSTALL.txt                解压版安装说明
└─ install-helper.bat         Windows 安装辅助脚本
```

## 兼容性

- Chrome / Edge，Manifest V3，最低 Chrome 109。
- 强依赖智联企业端页面的 DOM 结构。智联改版后可能识别失败，用「诊断」导出 JSON 提 Issue 即可适配。
- 只在智联企业端「人才管理 → 投递简历」链路验证过；其他业务线未测试。
- 大模型是可选增强：不配 Key 也能跑，只是退化成关键词粗筛。

## 开发

```bash
git clone https://github.com/Cuuuuul/zhaopin-resume-matcher-open.git
# 1. chrome://extensions/ → 开发者模式 → 加载解压缩的扩展 → 选 智联简历匹配助手/
# 2. 改完代码点该扩展的「重新加载」，再刷新智联页面
```

纯前端、无构建步骤、无运行时依赖（xlsx 导出是手写的）。提交前请确认：

- `manifest.json` 不新增不必要的权限；
- 不引入投递/打招呼/群发这类自动化；
- 页面选择器改动请在 Issue 或 PR 里附上「诊断」JSON 的脱敏片段。

## 参与

Issue 和 PR 都欢迎。报 bug 时最有用的三样东西：**现象截图 + 诊断 JSON（脱敏）+ 浏览器版本**。

## 许可证

[AGPL-3.0-only](LICENSE)（全文见 [`LICENSE`](LICENSE)，补充说明见 [`LICENSE.md`](LICENSE.md)）。如果要在闭源产品、私有化部署或商业服务里使用而不承担 AGPL 的开源义务，需要另行取得[商业许可](COMMERCIAL_LICENSE.md)。

---

<div align="center"><sub>

**English** — A Chrome/Edge (Manifest V3) extension for the Zhaopin enterprise portal that scores incoming resumes against a job description with an LLM + rule engine, then sorts, filters and exports the shortlist. Read-only by default: it never applies, greets or mass-messages candidates, and your API key never leaves your browser. Requires Chrome 109+.

</sub></div>
