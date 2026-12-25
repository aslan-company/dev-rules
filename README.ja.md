# dev-rules

[English](README.md) | 日本語

[pstack](https://github.com/cursor/plugins/tree/main/pstack) の拡張です。役割は3つです。

- **仕様が先。** 実装を始める前に、人が仕様を承認する。
- **整合と追跡。** 仕様どうしを突き合わせ、受け入れ条件ごとにテストを結び付ける。
- **強制。** この関門を飛ばす操作を CI とフックが止める。Git の規約もいくつか確かめる。

設計、コードの書き方、リファクタリング、デバッグ、検証の進め方は pstack の役割です。このリポジトリにあるのは、Claude が読む規約（[rules.ja.md](rules.ja.md)）、フックの入った Claude Code プラグイン、CI の再利用ワークフローです。

## 使い方

### Mac で1回だけ

```sh
claude plugin marketplace add aslan-company/dev-rules#main
claude plugin install dev-rules@aslan
```

Claude Code にまだ `poteto-mode` スキルがなければ、pstack も入れます。

```sh
claude plugin marketplace add cursor/plugins
claude plugin install pstack@cursor-plugins
```

これで、この Mac のどのフォルダで Claude Code を開いても、次の2つが自動で効きます。呼び出す必要はありません。

- 会話とサブエージェントの始めに、規約を Claude に読ませる。
- 規約を破る操作（`develop` の上での commit、Closes のない PR など）を、その場で理由付きで止める。

### 新しいプロジェクトで1回だけ

Claude Code で `/dev-rules:init` を実行します。準備がまだのリポジトリで会話を始めると、Claude の方から提案します。AGENTS.md、`.dev-rules.json`、CI、lefthook、GitHub の設定（squash と rebase を消す、など）が入ります。

### 言語

`.dev-rules.json` の `"lang"` を `"en"`（既定）か `"ja"` にします。フックと CI のメッセージ、Claude に渡す規約（`rules.md` か `rules.ja.md`）、AI レビューの指摘がその言語になります。仕様は `"lang"` に関係なく、英語と日本語のどちらの組の言葉でも書けます（「仕様ファースト」を参照）。CI のジョブ名は常に英語です。

### 規約を変える時

このリポジトリに PR を出します。`develop` に入れ、`main` にリリースすると各 Mac に届きます。届かない時は `claude plugin marketplace update aslan` を実行します。

## 止めるもの

| 規約 | 止める場所 |
| --- | --- |
| `main`・`develop` に直接 commit・push しない | フック、lefthook |
| ブランチは `develop` から `種類/issue番号-名前` で切る | フック、CI |
| PR は `develop` 宛てで `Closes #番号` 付き、issue は実在して開いている | フック、CI |
| マージはマージコミットだけ、CI が緑の PR だけ、`main` 宛ては人が | フック、GitHub の設定 |
| poteto-mode で進める | 規約の文書だけ |
| git フックを飛ばさない | フック |
| 鍵や `.env` をコミットしない | フック、lefthook の gitleaks |
| 機能の実装は、その仕様の PR を人がマージしてから始める | 規約の文書だけ |
| 仕様の PR（`spec/` のブランチ）は仕様の文書だけを変え、変えた仕様は「合意」にし、関わる仕様を見直す | CI |
| 実装の PR では仕様を書き換えない（状態を「実装済み」にするだけ） | CI |
| 実装済みの仕様の受け入れ条件には、ID を名前に持つテストがある | CI |
| 仕様の PR は、Claude による仕様一式との突き合わせで指摘が残っていない | CI（要 `CLAUDE_CODE_OAUTH_TOKEN`） |
| `spec/` のブランチは、そのツリーで手元の仕様のレビューが PASS してから push する | フック、lefthook（判断を頼む時は人が `DEV_RULES_SPEC_DECISION=1` で push できる） |
| 指摘を `/spec-dismiss` で外せるのは管理者だけ | フック（Claude が gh・curl・MCP のツールで書き込むのを止める）、CI（管理者の、編集されていないコメントだけ数える） |
| 用語集・ドメインの説明・ADR も spec/ のブランチで変える | CI |
| 仕様の PR は人がマージする | フック |

マージの規約は、`gh pr merge`、GitHub の API でのマージ（`gh api`、`curl`）、GitHub の MCP の道具、pstack の `merge-gate` に効きます。どの PR をマージするのかフックに分からない時は、止めます。フックが読むのはコマンドの行だけなので、ほかのスクリプトの中で行うマージは見えません。

人が GitHub の画面で行う操作（CI が赤い PR のマージなど）は、ブランチ保護がないと止められません。公開リポジトリと、有料プランの非公開リポジトリでは、CI のチェックを必須にできます。GitHub Free の非公開リポジトリではできないので、赤い PR も手でマージできてしまいます。

### Claude Code の外で

フックが動くのは Claude Code の中だけです。Codex などほかの道具や、人のターミナルでは次のとおりです。

| 規約 | 効くもの |
| --- | --- |
| ブランチ名、PR の行き先、issue の参照 | CI |
| 仕様の書式、仕様の PR の中身、受け入れ条件ごとのテスト、AI のレビュー | CI |
| `main` と `develop` への直接 push、手元の PASS のない `spec/` の push、秘密情報を止める | lefthook（入れてあれば） |
| マージコミットだけ | GitHub の設定 |
| CI が緑の PR だけマージする | なし（ブランチ保護でチェックを必須にすれば効く） |
| 仕様の PR と `main` 宛ての PR は人がマージする、指摘を外すのは人だけ | なし（マージの規約は `AGENTS.md` に書いてある） |
| git フックを飛ばさない、`develop` から切る | なし（ブランチの規約は `AGENTS.md` に書いてある） |

## 仕様ファースト

`.dev-rules.json` に `"spec": true` があるリポジトリでは、仕様を先にマージし、実装はそのあとに作ります。

仕様の書式は `scripts/spec-check.mjs` が読みます。どのリポジトリでも、英語と日本語のどちらの組の言葉でも書けます。1 つの仕様の中で混ぜると誤りです。雛形は [_template.md](templates/docs/specs/_template.md)（英語）と [_template.ja.md](templates/docs/specs/_template.ja.md)（日本語）。

| 日本語 | 英語 |
| --- | --- |
| `- 状態:` 草案・合意・実装済み | `- Status:` Draft・Agreed・Implemented |
| `- 版:` | `- Version:` |
| `- 接頭辞:` | `- Prefix:` |
| `- 関わる仕様:`（ない時は なし） | `- Related specs:`（None） |
| `## 受け入れ条件`、`## テストデータ`、`## 非機能の条件` | `## Acceptance criteria`、`## Test data`、`## Non-functional requirements` |
| 列 ID・種別・前提条件・操作・期待結果・テスト | ID・Kind・Precondition・Action・Expected result・Test |
| 種別 正常・異常・境界値・権限 | Normal・Error・Boundary・Permission |
| テスト E2E・API・単体・手動 | E2E・API・Unit・Manual |
| `影響なし: ファイル名 理由` | `No impact: file-name reason` |

仕様の横に置いた `booking.ja.md` のような翻訳は仕様として扱いません。書式の確認もせず、AI レビューにも渡しません。

1. 仕様は `docs/specs/` に1機能1ファイルで書く（雛形は [templates/docs/specs/_template.ja.md](templates/docs/specs/_template.ja.md)）。`- 状態:` は 草案・合意・実装済み のどれか。`- 関わる仕様:` に、前提にしている仕様や影響を与える仕様のファイル名を並べる（ない時は「なし」）。
2. 仕様の PR は `spec/issue番号-名前` のブランチで出す。変えてよいのは `docs/specs`、`docs/domain`、`docs/adr`、`docs/glossary.md` だけ。変えた仕様は「合意」にする。関わる仕様は一緒に直すか、変更メモ `docs/specs/changes/<issue番号>.md` に `影響なし: ファイル名 理由` と書く。この仕様の PR での人の決定も変更メモに書く。状態のほかも変えた仕様は、版も変える。人がマージする。
3. 実装の PR では仕様を書き換えない。受け入れ条件の ID（`BOOK-01` など）をテストの名前に入れる。状態を「実装済み」にすると、自動化した ID 全部にテストがないと CI が落ちる。

4. spec/ のブランチを push する前に、手元のレビュー `node <dev-rules>/scripts/spec-review.mjs --local` を走らせる（`<dev-rules>` は dev-rules を clone した場所かプラグインのフォルダ）。結果は今のツリーごとに `.git/dev-rules/` に残り、フック（Claude）と lefthook（人）は、それが PASS の時だけ spec/ のブランチの push を通す。人の判断が要る時は、人が `DEV_RULES_SPEC_DECISION=1` を付けて push し、PR を Draft で出す。Claude にはできない。
5. 仕様の PR では、CI の「1 Spec consistency (AI)」がマージ候補で同じレビューを走らせる。Claude Code（`claude -p`、claude-opus-5-5、道具なし）に 2 回聞く。1 回目は変えた仕様それぞれの品質を用語集と合わせて、2 回目は仕様一式（`docs/specs`、`docs/domain`、`docs/adr`、`docs/glossary.md`）と差分と変更メモで整合と影響範囲を見る。プロンプトは [prompts/](prompts) にある。結果は PASS、FAIL（指摘か修正が残る）、NEEDS_DECISION（人が選ぶ必要がある）、INCONCLUSIVE（渡した文書を AI が全部読んでいない）、ERROR のどれかで、緑は PASS だけ。修正案は元の文の引用と置き換え後の文で出し、元の文がファイルにない案は捨て、AUTO_FIX は根拠が差分か変更メモの引用でなければ APPROVAL_REQUIRED に落とす。指摘が誤りの時は、リポジトリの管理者が PR に `/spec-dismiss F番号 理由` とコメントすると、その指摘を外してやり直す。外した指摘は、指していた箇所が変わると効かなくなる。レビューが拠る入力（仕様一式、差分、変更メモ、モデル、プロンプト、外した指摘、`lang`）が前回と同じなら、前回の PASS・FAIL・NEEDS_DECISION を Claude に聞き直さずに使い、新しいマージ候補で記録し直す。ERROR と INCONCLUSIVE は聞き直す。
6. 毎週月曜 9 時（日本時間）に「Full spec review (AI)」が trunk の仕様一式を全体レビューし、指摘があれば `spec-conflict` ラベルの issue を立てる。issue には指摘に名前が出た仕様と、それとつながる仕様を載せる。誤検出は管理者がその issue に `/spec-dismiss` を書いて外す。

Claude は人の GitHub アカウントで書き込むので、CI からは Claude のコメントと人のコメントを見分けられない。Claude が `/spec-dismiss` を書き込むのを止めるのは、プラグインのフックだけ。ブラウザなどフックの届かない道具で書き込めば止められないので、指摘の外し方は人が決めるという約束が前提になる。
レビューは Claude Code をサブスクで動かす。`claude setup-token` で作ったトークン（1 年有効）を、リポジトリの Actions の secret に `CLAUDE_CODE_OAUTH_TOKEN` として登録する。API の別料金はかからないが、トークンを作った人のサブスクの利用枠を使い、1 回のレビューは仕様一式を全部読む。トークンはその人に結び付くので、組織で共有する時は API キーに切り替える方がよい。サブスクのトークンを Anthropic の SDK や API に直接渡す使い方は規約で認められていないので、Claude Code の CLI を通す。

書式と PR ごとの決まりを確かめるのは CI の「0 Spec rules」で、手元では dev-rules の `scripts/spec-check.mjs` をリポジトリの中で実行すると同じ結果が出ます。

## CI のランナーを選ぶ

CI のジョブはふだん `ubuntu-latest` で動きます。別のランナーで動かすには、リポジトリの Actions の変数 `CI_RUNNER` に、そのラベル（たとえば `blacksmith-2vcpu-ubuntu-2404`）を入れます。テンプレートがこれを再利用ワークフローの入力 `runner` に渡します。変数を消すと `ubuntu-latest` に戻ります。非公開のリポジトリが組織の GitHub Actions の無料枠を使い切った時に使います。

## 開発

```sh
node --test
claude plugin validate .
```

dev-rules 自身も仕様ファーストで開発します（`.dev-rules.json` の `"spec": true`）。仕様は `docs/specs/` に置き、dev-rules の PR では、その PR のスクリプトで「0 Spec rules」と「1 Spec consistency (AI)」が動きます（`pr-rules-self.yml`、`spec-review-self.yml`）。
