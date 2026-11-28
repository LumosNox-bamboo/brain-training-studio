# 脑力练习场

[开始在线训练](https://lumosnox-bamboo.github.io/brain-training-studio/)

五个原创练习涵盖魔方墙找茬、一秒快门、六边速滑、公约数列和缤纷叠影。每项五档，按判分题数记录进度。另有 30 分钟模拟、错题重做和题型参考资料。基准测试固定为进阶档，每项 5 题，记录逐题结果、分项正确题数、用时和过程指标，以同版本首测作为个人基线。

练习是独立项目。题型资料列出了参考的往季玩法和相关研究。进度与设置保存在访问者自己的浏览器中。

GitHub Pages 从 `main` 分支的 `docs/` 发布。可直接打开 `docs/index.html` 进行本地练习，或运行 `node build.mjs` 生成离线单文件 `开始训练.html`。

## 分龄采样

[固定卷 A1 试做页](https://lumosnox-bamboo.github.io/brain-training-studio/?study=A1)提供 25 道固定题，五项各 5 题，题目、顺序与一秒快门曝光时长统一。当前试做结果仅留在各自的浏览器，公开收集尚未开放。计划参加正式采样的人应等提交入口开放后开始。

正式采样面向自愿参加的成年人。参与者完成固定卷后可自行选择提交，填写年龄段和设备类别。保存卷号、随机提交编号、逐题正误与跳过、毫秒用时、适用题型的滑动或配对次数以及中断情况。同一个提交编号重试时只保存一次。首次参与由本人确认。样本库明细通过登录的 Cloudflare 账户访问。

### 管理员导出

在 Cloudflare 私有 D1 数据库部署完成后，从项目目录运行以下命令，使用授权给个人账户的 `brain-study-personal` 登录配置。每行对应一题，同一份答卷可用 `anonymous_session` 串联。

```sh
mkdir -p norm-data
npx wrangler d1 execute brain-training-norms --profile brain-study-personal --remote \
  --config collector/wrangler.jsonc --file collector/export.sql --json > norm-data/samples.json
```

做分龄比较时保留同一卷号，按年龄段报告有效样本数、正确率和跳过率。用时和步数在全对题中计算中位数与四分位数，检查设备类别和暂停是否影响结果。公开招募的数据描述参与样本的分布。
