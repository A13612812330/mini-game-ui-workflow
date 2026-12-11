# 运行手册

## 本机准备

- 画布使用 Node.js 22 或更新版本和近期的 Edge、Chrome 或 Firefox。无需运行 npm install，也不需要原工作台、4196 端口或任何 MCP。
- 一键模型调用使用当前电脑已安装并已登录的 Codex CLI，账号需支持图片生成。工作台自动使用账号的默认模型。Windows 会先尝试本机 npm 安装位置，再找 `codex.exe`；macOS/Linux 查找 `codex`。可通过环境变量 `ART_WORKFLOW_CODEX` 指定本机可执行文件或 CLI JS 入口，`ART_WORKFLOW_MODEL` 可指定已有模型。
- 自动 PSD 解析需使用登录的 Codex CLI，并在 Python 环境中安装 [requirements-psd.txt](requirements-psd.txt) 中的包。按顺序使用 `ART_WORKFLOW_PYTHON` 指定的解释器、已激活的 `VIRTUAL_ENV`、本机配置 `~/.mini-game-ui-workflow/python-path`，最后回退到系统 Python。配置文件用 UTF-8 写一行解释器的绝对路径，适合系统 `python` 未绑定的机器。依赖只影响自动解析，画布与手动选区 PSD 可继续使用。

以下命令中 `<技能目录>` 指本技能实际安装位置，`<项目目录>` 是这次工作的独立文件夹。给含空格或中文的路径加引号。

## 搭建和启动

```text
node "<技能目录>/scripts/workflow.cjs" build --project-dir "<项目目录>"
node "<项目目录>/ui-workbench/start.cjs"
```

`build` 将 HTML、样式、浏览器脚本、PSD 库和本地服务一起复制到项目中的 `ui-workbench/`。`start.cjs` 默认在 `127.0.0.1:4296` 启动，打开它报告的浏览器地址即可。启动后可访问 `/api/health` 核对服务。端口冲突时，启动命令可追加 `--port 4297`。重复搭建会复用相同的文件，遇到内容不同的已有文件时可用 `build --out-dir "<新目录>"` 并启动新目录下的入口。

启动时会读取同一项目已登记的 `mini-game-ui.workflow.json`，也可以从空白项目开始。项目编辑数据保存在当前浏览器和访问地址，换浏览器或端口前可从左侧项目菜单导出备份。生图和精修需要本机 CLI，导图、圈选、组合和手动选区 PSD 可离线使用。

## 建档、生成与继续

批量时先以用户确认的任务表核对总数与分配。不同主图分别建档。同一主图的一组方向若能用同一个提示词和参考分组准确表达，沿用同一项目；若各方向的改动范围或配图用途不同，分开建轮次或子项目，并沿用批次任务编号。继续已有项目时，区分目标总数和追加数，继续前核对已有结果。

1. 把缺失的张数、主要改动部位、风格与力度、保留项合并询问，取得答复或代定授权后再提交生图。通过 `init` 显式登记用户确认的主图、参考和需求。重复 `--ref` 传多张。`--scope` 取 `materials`（换美术素材）、`ui`（只换 UI）或 `restyle`（整体换风格）。`--strength` 取 `subtle`、`balanced` 或 `bold`。精确总量用 `--count`（1–32），指定每个参考方向的数量用 `--variants`（1–4）。两种数量用法二选一。不同主图使用独立项目目录，分别传入属于该任务的参考图，用 `--ref-focus "序号=用途"` 逐图指定参考点，序号从 1 起，按本任务的 `--ref` 顺序编号。参考方式可指定 `--reference-mode together`（每张候选共同参考）或 `directions`（分别出候选）。默认 `auto` 按参考方向分配，张数少于参考数时综合参考。工作台中可继续编辑每张参考用途与分组。

   ```text
   node "<技能目录>/scripts/workflow.cjs" init --project-dir "<项目目录>" --name "花园集市" --main "<主图.png>" --ref "<风格一.png>" --ref "<风格二.png>" --ref-focus "1=仅参考配色" --ref-focus "2=仅参考按钮造型" --reference-mode together --scope "materials" --strength "bold" --count 4 --game-title "花园集市" --prompt "换成剪纸材质，保留标题和功能入口"
   ```

   该命令复制源文件到 `inputs/` 并创建 `mini-game-ui.workflow.json`，不会向外发送文件或调用模型。已存在的清单沿用当前项目，不重新初始化。

2. 用上面的搭建命令和 `start.cjs` 启动。工作台会载入清单的主图、参考、提示词、数量及已登记结果。浏览器里的任务支持共用或独立主图、各自的编号参考图和提示词，产出按 `A1、B1、A2、B2` 交错排列。

3. 在「生图」页确认参考和区域，点击「开始生图」。可以在工作台看实际状态、取消或重试未完成任务。使用当前对话生图时，改走下面的同步路线，避免对同一轮重复生成：

   ```text
   node "<技能目录>/scripts/workflow.cjs" plan --project-dir "<项目目录>"
   node "<技能目录>/scripts/workflow.cjs" add-result --project-dir "<项目目录>" --slot 1 --file "<实际结果.png>"
   ```

   `plan` 列出尚未完成的槽位、参考 ID 及参考用途。补失败项用原槽位。用户明确要求追加时，在 `plan` 核对已有和待完成数量后执行：

   ```text
   node "<技能目录>/scripts/workflow.cjs" append --project-dir "<项目目录>" --count 2
   ```

   `append` 新增两个位置，原编号、参考分组和已生成文件保持不变。建任务与生成图片分开执行。生图时将允许改动的主图作为编辑目标，并将对应参考实际附到图像任务中。按槽位登记后，通过左侧「同步清单结果」导入，打开工作台时也会读取清单。工作台生成和保存的结果在浏览器项目中查看，`plan` 只列清单任务。

## 批量套图排版

用有 Pillow 的本机 Python 运行包内的排版工具。可复用自动 PSD 配置里的 Python，或者使用本机另一套已有 Pillow 的解释器。输入是 UTF-8 JSON，pages 给出共同的页序，styles 中每项是一套风格。files 按同一页序填写绝对路径或相对清单的路径，缺页写 null。

```json
{
  "title": "菜园小铺",
  "pages": ["首页", "游戏页", "结算页"],
  "styles": [
    {"id": "A", "name": "手绘", "files": ["A1.png", "A2.png", "A3.png"]},
    {"id": "B", "name": "立体", "files": ["B1.png", "B2.png", null]}
  ]
}
```

```text
"<Python解释器>" "<技能目录>/scripts/export_style_sheets.py" "<项目目录>/sheet-layout.json" --out-dir "<项目目录>/风格套图"
```

输出 comparison.png、A-sheet.png、B-sheet.png 和 sheet-index.json。索引记录每页的编号、来源、格子及实际图片坐标，缺页的图片坐标为 null。每列对应同一页，源图按比例适配。用 --tile-width 和 --tile-height 可指定预览格子尺寸。超过画布尺寸预算时，工具为整套图统一缩小预览格子。系统缺少中文字体时用 --font 指定字体文件。新版套图放到新目录。合成图用于批量对照，定稿和 PSD 拆分使用相应的单页图片。

## 画布、终版和 PSD 验收

- 多页多风格使用同列对照。先按选定主图或风格锚点统一主题，再逐页生成和验收。总览以页面为列、风格为行，页面编号与页名写在图外；另按相同列序为每种风格各导出一张套图。统一预览缩放、保留每个界面完整范围，留下单页源图供定稿或解析 PSD。

- 展示候选时同时问选哪张，以及定稿后是否需要分层 PSD。已经确定交付格式时直接沿用。
- 原始底板可从第一步直接进入画布；生图结果用「设为主图」。仅取素材选「作为画布来源」。点击「放大圈选」处理细节，逐项取独立图层时分开圈，最后批量收录。
- 点「完成，进入精修」保留原尺寸组合稿，在画布下方选择矩形或套索，配合修补快捷项与补充提示词。生成结果可以放大查看，确认后点「加入成品管理」。外部工具生成的终版可在成品管理「导入终版 PNG」，也可通过清单登记真实文件：

  ```text
  node "<技能目录>/scripts/workflow.cjs" record-final --project-dir "<项目目录>" --file "<确认终版.png>"
  ```

- 需要全图自动拆分时，在成品管理打开对应的终版，再点「解析成 PSD」。下载分层文件后复核。返回的文字层是像素层，遮挡底图是近似补底。独立素材与重叠区域的完整性需按图核对。
- 手动分层时，在成品管理打开同一张终版，点「手动圈选分层」。逐个圈选并收录元素，再点「导出选区 PSD」。每个选区生成一个独立像素层，未选区域透明，原整图隐藏。
- 对选定 PSD 检查宽高与终版一致，独立层能显示/隐藏。以下命令会拒绝尺寸不符或不足两层的文件，但不代替视觉验收：

  ```text
  node "<技能目录>/scripts/workflow.cjs" record-psd --project-dir "<项目目录>" --file "<实际分层.psd>"
  ```

终版实际文件放在项目目录下的 `outputs/`，每次登记保留独立文件。向使用者给出 PNG、按需 PSD、成功张数和仍需复核项。若没有生成或 PSD 产物，报告阻塞，不用参考图、合成稿截图或单层 PSD冒充已完成结果。
