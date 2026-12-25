---
name: init
description: 新しいリポジトリ、またはまだ .dev-rules.json のないリポジトリに、dev-rules の規約の準備を入れる。/dev-rules:init で呼ぶ。会話の始めに「規約の準備がない」と知らされた時も、人に提案してから使う。
---

# 規約の準備

リポジトリに dev-rules の規約を入れる。最初に poteto-mode を読み込み、その手順で進める。手順はどれも、すでに済んでいれば飛ばす（何度走らせても同じ結果になる）。

テンプレートは `${CLAUDE_PLUGIN_ROOT}/templates/` にある。

0. **言語を聞く。** チームが英語と日本語のどちらで作業するかを人に聞く。以下では `"lang": "en"` か `"lang": "ja"` を使い、その言語のファイルを置く。
1. **リポジトリを確かめる。** git リポジトリでなければ `git init -b main` する。GitHub のリポジトリがなければ、どの組織に、公開か非公開かを人に聞いてから `gh repo create` する。
2. **ブランチを用意する。** `main` に最初のコミットがなければ、README だけのコミットを `main` に作って push する（規約ができる前の1回だけの例外）。`develop` がなければ `main` から作って push する。
3. **GitHub の設定を変える。** これはリポジトリの設定を変えるので、何を変えるかを人に見せて OK をもらってから実行する。
   ```sh
   gh repo edit <owner/repo> --default-branch develop --delete-branch-on-merge \
     --enable-merge-commit --enable-squash-merge=false --enable-rebase-merge=false
   ```
4. **issue を立てる。** タイトルは「dev-rules の規約を入れる」。
5. **作業ブランチを切る。** `git switch -c chore/<issue番号>-dev-rules origin/develop`
6. **ファイルを置く。** テンプレートから次をコピーする。すでにあるファイルは上書きせず、足りない部分だけを足す。
   - `.dev-rules.json`（`"lang"` を 0 で聞いた言語にする。ほかはブランチ名を変えたい時だけ中身を変える。`"spec": true` で仕様ファーストの確認が入る。仕様の置き場所を変える時は `"spec": {"dir": "...", "paths": [...]}`）
   - `docs/specs/_template.md`（仕様の雛形。仕様の書き方は dev-rules の README の「仕様ファースト」。日本語なら `_template.ja.md` を `docs/specs/_template.md` としてコピーする）
   - `AGENTS.md`（「このリポジトリのこと」はリポジトリに合わせて埋める）と `CLAUDE.md`。日本語なら `AGENTS.ja.md` を `AGENTS.md` としてコピーする
   - `.claude/settings.json` の `extraKnownMarketplaces` と `enabledPlugins`
   - `.github/workflows/pr-rules.yml` と `.github/workflows/spec-review.yml`。spec-review は Claude Code をサブスクで動かす。人に、手元で `claude setup-token` を実行して出たトークンを、リポジトリの Settings → Secrets and variables → Actions に `CLAUDE_CODE_OAUTH_TOKEN` として登録してもらう（Claude はトークンに触れない）。
   - `lefthook.yml` のジョブ、`.lefthook/pre-push/protect-branches.sh`、`.lefthook/pre-push/spec-review-gate.sh`（手元の仕様のレビューが PASS していない spec/ のブランチの push を止める）。trunk と release の名前を変えたなら、スクリプトのブランチ名も合わせる。lefthook がなければ `brew install lefthook gitleaks` を人に頼み、入ったら `lefthook install` する。
   - リポジトリにリンターやフォーマッターがあれば、lefthook の pre-commit と CI に足す。なければ言語に合うものを人に提案する。
7. **PR を出す。** `develop` 宛てで、本文に `Closes #<issue番号>`。CI が緑になったらマージコミットでマージする。

終わったら、何を入れたかと、人がやること（lefthook のインストールなど）を短く伝える。
