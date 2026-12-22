# 对话文档导出

把 DeepSeek Harness 的当前对话直接导出为 **Word（.docx）**、**PDF（.pdf）** 或 **Markdown（.md）**，方便学习笔记、工作记录、整理归档和提交材料。

这是一个本地双端插件：在任意对话标题栏右侧点击 **导出对话**，选择格式、导出范围和需要包含的内容，即可直接下载文件。界面保持简单，文档也不加封面、主题或装饰性版式。

## 下载与安装

当前版本：**v1.1.0**。支持 DeepSeek Harness `0.3.0-rc.4`（`engines.dsh: ^0.3.0-rc.4`）。

### 下载

- **推荐：下载 Release 安装包**  
  打开 [Releases](https://github.com/Baiyu5555/dsh-document-export/releases/latest)，在 **v1.1.0** 的 **Assets** 中下载 [`dsh-document-export-v1.1.0.zip`](https://github.com/Baiyu5555/dsh-document-export/releases/download/v1.1.0/dsh-document-export-v1.1.0.zip)，解压后得到 `dsh-document-export` 文件夹。
- **或者下载源码 ZIP**  
  在仓库页面点击绿色 **Code → Download ZIP**，解压后同样得到包含 `package.json` 的 `dsh-document-export` 文件夹。
- **或者用 Git 克隆**

  ```powershell
  git clone https://github.com/Baiyu5555/dsh-document-export.git
  cd dsh-document-export
  npm install
  ```

### 安装到 DeepSeek Harness

1. 打开 DeepSeek Harness，点击左侧的 **插件**。
2. 点击右上角的 **添加插件**，选择从本地目录 / 本地文件夹安装（不同版本菜单文字可能略有不同）。
3. 选择解压或克隆得到的 `dsh-document-export` 文件夹本身——它应当直接包含 `package.json`，不要选择 `src` 或 `client.js`。
4. 安装完成后，在已安装插件列表中找到 **对话文档导出**，确认开关已开启。首次安装时 DSH 会处理插件依赖；如果 DSH 没有自动安装依赖，请先在该文件夹运行 `npm install` 后再添加本地目录。
5. 回到一段对话，标题栏右侧会出现 **导出对话**。首次打开导出弹窗时，当前对话会被自动读取。

发布包和克隆下来的源码都不包含 `node_modules`，依赖会根据 `package.json` 在线安装。更新插件时，下载新版 Release ZIP 替换文件夹内容，或在克隆目录执行 `git pull`，然后重新打开插件/对话。

![导出对话弹窗：Word / PDF / Markdown 三种格式、导出范围与内容选项](docs/screenshots/dialog.webp)

选择“自选轮次”后，可以逐轮勾选任意中间轮次；每行会显示原轮次编号和提问预览：

![自选轮次：逐轮勾选任意轮次](docs/screenshots/range-picker.webp)

下面是同一段学习对话生成的 Word 样张（经 LibreOffice 渲染）与直接生成的 PDF 样张：

![Word 文档样张](docs/screenshots/word-sample.png)

![PDF 文档样张](docs/screenshots/pdf-sample.png)

可直接下载：[Word 样张](examples/sample-study.docx) · [PDF 样张](examples/sample-study.pdf) · [Markdown 样张](examples/sample-study.md) · [带可选内容的 PDF 样张](examples/sample-study-full.pdf) · [带可选内容的 Markdown 样张](examples/sample-study-full.md) · [只导出后 1 轮的 PDF 样张](examples/sample-study-last-turn.pdf)

## 使用

1. 打开一段已产生问答的对话。
2. 点击标题栏右侧的 **导出对话**。
3. 选择 **Word 文档**、**PDF 文档** 或 **Markdown 文档**；按需勾选是否包含思考过程、工具调用、中间回复。敏感信息遮掩默认开启。
4. 在 **导出范围** 中选择：
   - **全部**：导出所有轮次；
   - **前几轮 / 后几轮**：输入 1 到总轮数之间的数量，只导出最前或最后几轮；
   - **自选轮次**：逐轮勾选，可以只保留中间任意几轮，也可以配合“全选 / 清空”快速调整。
5. 点击 **导出 .docx / .pdf / .md**，在保存窗口确认位置即可。文件由本机直接生成，不经过浏览器打印对话框。

导出范围只影响这一次导出；被选中的轮次保留原来的“第 N 轮”编号，不会重新编号。带范围的文件名会加后缀，例如 `..._前2轮_2026-12-21.docx`、`..._后3轮_...pdf`、`..._自选2轮_...md`；全部导出时不加后缀。

## 文档样式

Word 和 PDF 都按普通的学习/工作文档排版；Markdown 使用清楚的纯文本标题层级，保留原始 Markdown 内容。

- 文档标题、导出时间、轮次与消息数；
- 按轮次分节，每轮用 **提问 / 回答** 小标题区分；
- 只有 **第 N 轮 / 提问 / 回答** 三类定位标题使用蓝色，其余对话内容（包括正文、列表、表格、代码、链接、思考和工具内容）一律使用黑色文字，方便快速查找；
- 标题、正文、列表、编号列表、任务清单、引用、表格、代码块；
- 可点击的网页/邮箱链接；
- 页脚页码；
- 可选内容放在回答之后：**思考过程 → 中间回复 → 工具调用**，工具参数会格式化，结果错误用浅红色底标出。

**Word** 使用普通段落、标题样式、真实表格和域页码，可以在 Word / WPS 中继续编辑和调整。

**PDF** 直接生成 A4 矢量文档，文字可搜索、可复制，使用系统中文字体（Windows 上优先使用等线 DengXian，其次黑体/微软雅黑等）。生成时不依赖浏览器、打印对话框或外部服务。

**Markdown** 适合 Obsidian、Typora、VS Code 和 Git 管理：文档标题用一级标题，轮次用二级标题，提问 / 回答用三级标题；回答内部自带的标题会自动降级，避免打乱目录层级；列表、表格、引用和代码块保留原始 Markdown。字体颜色规则只适用于 Word / PDF，Markdown 本身不带颜色。

## 支持的内容

- 提问与最终回答（始终包含）
- 思考过程（可选）
- 工具调用：名称、状态、参数、结果（可选；参数与结果分别保留前 4000 / 5000 个字符，截短处有说明）
- 中间回复（可选）
- 任务清单、嵌套列表、表格、引用、标题、粗斜体、行内代码、围栏代码块、链接、分隔线
- 图片附件：PNG / JPEG（Word 也支持 GIF / BMP）在大小限制内嵌入；单张上限 5 MB，单次总计上限 30 MB。其它格式、过大、缺失或损坏的图片保留文字占位。Markdown 始终使用文字占位，不写入巨大的 base64 数据。
- 脱敏默认开启：遮掩常见私钥块、`sk-…` / `ghp_…` 等令牌、JWT、Bearer 凭据、带标签的口令、邮箱、Windows/Unix 本地路径、手机号与 IPv4 地址。规则式遮掩可能漏报或误报，分享前请人工复核。

默认只收录人类提问和每轮最终回答；系统提示、技能目录、运行时注入和被回退（`dsh-rewind`）的旧消息不会进入文档。若在助手仍在生成时导出，文档会注明是进行中的快照。

## 隐私与限制

- 只读取当前会话，只在本机生成文件，不访问外网、无遥测、不写会话日志。
- 两个 Host 路由沿用 DSH Web 的同源与连接校验；不会暴露给其它网页。
- 只导出当前会话；不支持历史会话列表。导出范围支持全部、前几轮、后几轮和任意轮次勾选；默认只导出最终问答，思考过程 / 工具调用 / 中间回复仍为可选附加内容。
- Markdown 支持的是常见 GFM 子集，不含数学公式、Mermaid 或完整 HTML 渲染；原始 HTML 会作为普通文本保留。
- PDF 需要系统中文字体。当前 Windows 环境已用等线字体实际生成并检查；若系统缺少可用字体，请改用 Word 或安装中文字体。

## 兼容性与验证

- 运行环境：DeepSeek Harness `0.3.0-rc.4`，Web 载体（桌面版或 `dsh web`）。
- `engines.dsh`：`^0.3.0-rc.4`。
- 测试：`npm test`（65 项，涵盖会话提取、脱敏、Markdown 导出、轮次范围选择、DOCX 内容与结构、PDF 二进制与字体嵌入、标题着色规则、长工具输出分页、路由安全、客户端字典/主题 token）。
- 视觉检查：用 LibreOffice 把真实生成的 DOCX 转成 PDF，以及直接用 Poppler 渲染生成的 PDF，检查了正文、表格、代码、列表、分页和页码。

## 开发

```powershell
cd dsh-document-export
npm install
npm test
npm run make-samples
```

依赖（运行时）：`docx`（Word OOXML）、`pdfkit`（直接 PDF）、`marked`（Markdown 词法解析）。

| 路径 | 作用 |
| --- | --- |
| `index.js` | Host 插件入口，注册两条同源 JSON 路由 |
| `client.js` | 标题栏入口、导出弹窗、直接下载 |
| `src/extract.js` | 从 DSH 会话日志提取可读对话模型 |
| `src/redact.js` | 规则式敏感信息遮掩 |
| `src/markdown-model.js` | Markdown → 两种渲染器共用的文档模型 |
| `src/docx.js` | Word 文档生成 |
| `src/pdf.js` | PDF 直接生成（PDFKit + 系统中文字体） |
| `src/markdown-export.js` | Markdown 文件生成（保留原始 Markdown、可选附加内容、标题降级） |
| `src/production.js` | Host 路由、摘要、文件生成编排 |
| `src/images.js` `src/utils.js` `src/i18n.js` | 图片读取/尺寸、日期/文件名、文档标签 |
| `tests/` | 自动化测试 |
| `examples/` `docs/screenshots/` | 生成的样张与界面截图 |

## 许可

[MIT](LICENSE)
