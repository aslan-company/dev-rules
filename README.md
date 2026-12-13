# dev-rules

開発の規約（[rules.md](rules.md)）と、それを守らせる Claude Code プラグイン、CI の再利用ワークフロー。

## 使い方

### Mac で1回だけ

```sh
claude plugin marketplace add aslan-company/dev-rules#main
claude plugin install dev-rules@aslan
```

これで、この Mac のどのフォルダで Claude Code を開いても、次の2つが自動で効きます。呼び出す必要はありません。

- 会話とサブエージェントの始めに、規約を Claude に読ませる。
- 規約を破る操作（`develop` の上での commit、Closes のない PR、poteto-mode を読む前の編集など）を、その場で理由付きで止める。

### 新しいプロジェクトで1回だけ

Claude Code で `/dev-rules:init` を実行します。準備がまだのリポジトリで会話を始めると、Claude の方から提案します。AGENTS.md、`.dev-rules.json`、CI、lefthook、GitHub の設定（squash と rebase を消す、など）が入ります。

### 規約を変える時

このリポジトリに PR を出します。`develop` に入れ、`main` にリリースすると各 Mac に届きます。届かない時は `claude plugin marketplace update aslan` を実行します。

## 止めるもの

| 規約 | 止める場所 |
| --- | --- |
| `main`・`develop` に直接 commit・push しない | フック、lefthook |
| ブランチは `develop` から `種類/issue番号-名前` で切る | フック、CI |
| PR は `develop` 宛てで `Closes #番号` 付き、issue は実在して開いている | フック、CI |
| マージはマージコミットだけ、CI が緑の PR だけ、`main` 宛ては人が | フック、GitHub の設定 |
| poteto-mode を読み込んでから作業する | フック（会話の始めに読ませ、読む前の編集と commit を止める） |
| git フックを飛ばさない | フック |
| 鍵や `.env` をコミットしない | フック、lefthook の gitleaks |
| 設計を先に出して人の承認を得る | 規約の文書だけ |

人が GitHub の画面で行う操作（CI が赤い PR のマージなど）は、ブランチ保護（有料）がないので止められません。

## 開発

```sh
node --test test/
claude plugin validate .
```
