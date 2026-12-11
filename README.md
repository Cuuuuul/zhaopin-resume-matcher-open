# 智联简历匹配助手

智联招聘企业端（人才管理 → 投递简历）的简历匹配浏览器扩展：读取候选人卡片与简历正文，按岗位 JD 做「规则 + 大模型」评分，输出匹配度、匹配点与不匹配点，支持排序、筛选和导出 Excel。

- **支持的浏览器**：Edge / Chrome，Manifest V3（Chrome 109+）。
- **核心功能**：岗位画像（JD 拆维度定权重）、批量打开简历抓正文、逐维度打分、按匹配度排序、标红、导出 Excel、导出 PDF。
- **内置岗位**：一个虚构的示例岗位（产品经理），可在设置中改成你自己的 JD、薪资、年龄/学历/城市/证书门槛。

## 安装

见 [INSTALL.txt](INSTALL.txt)（约 2 分钟，加载解压缩的扩展）。扩展自身的详细说明（配置模型、使用流程、评分方式、常见问题）见 [`智联简历匹配助手/README.md`](智联简历匹配助手/README.md)。

简要步骤：打开 `edge://extensions/`（Chrome 为 `chrome://extensions/`）→ 开启开发人员模式 → 加载解压缩的扩展 → 选择 `智联简历匹配助手` 文件夹 → 回智联页面刷新。

## 隐私说明

- **API Key 只存在本地**：配置的模型 API Key 仅保存在浏览器本地的 `chrome.storage` 中，不上传到任何自有服务器；请求只发往你配置的模型接口。
- **只读、不投递**：扩展只做只读点击（切换岗位筛选、打开简历）与页面内容读取，**不投递简历、不打招呼、不群发**；除「导出 PDF」和需二次确认的「批量不合适」外，不会改变智联上的候选人状态。
- **无遥测**：不收集、不上报任何使用数据。

## 目录结构

```
INSTALL.txt                  安装说明
install-helper.bat           Windows 安装辅助脚本（打开扩展页与文件夹）
智联简历匹配助手/             扩展本体（manifest.json、background.js、content/、lib/、options/、icons/）
```


## 许可证与商用

本项目采用 GNU Affero General Public License v3.0（AGPL-3.0-only）开源，详见 [LICENSE.md](LICENSE.md)。

如果你希望在闭源产品、私有化部署或商业服务中使用本项目而不遵守 AGPL 的开源义务，需要另行取得商业许可证，详见 [COMMERCIAL_LICENSE.md](COMMERCIAL_LICENSE.md)。
