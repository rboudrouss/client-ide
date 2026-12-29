set -e
export HOME=$1 GIT_AUTHOR_DATE='2026-01-01T00:00:00Z' GIT_COMMITTER_DATE='2026-01-01T00:00:00Z' GIT_CONFIG_NOSYSTEM=1
mkdir -p $HOME
cd $HOME
title() { echo "== $*"; }

git config --global user.name Test
git config --global user.email test@example.org
git config --global init.defaultBranch main
git config --global advice.detachedHead false
git config --global protocol.file.allow always

title commit
git init project
cd project
mkdir -p src docs
for i in $(seq 1 200); do echo "line $i of the file"; done > src/long.txt
printf 'one\ntwo\nthree\n' > numbers
printf 'caf\303\251\n' > "docs/caf$(printf '\303\251').md"
head -c 100000 /dev/zero > zeros
ln -s numbers link
echo '*.log' > .gitignore
touch noise.log
git add .
git status
git commit -m 'first commit'
git ls-files -s

title diff
sed -i 's/two/deux/; $a four' numbers
sed -i '100d' src/long.txt
git diff
git diff --stat
git diff --word-diff numbers
git commit -qam 'second commit'
git blame -s numbers
git log --stat --format='%H %an %s'
git show --format=%B HEAD~1:numbers

title hooks
printf '#!/bin/sh\necho hook of $GIT_AUTHOR_NAME: $(git diff --cached --name-only)\n' > .git/hooks/pre-commit
printf 'echo no interpreter: $(head -n 1 "$1")\n' > .git/hooks/commit-msg
printf '#!/bin/sh\nexit 3\n' > .git/hooks/pre-rebase
chmod +x .git/hooks/*
echo five >> numbers
git commit -am 'third commit' 2>&1
git rebase HEAD~1 2>&1 || echo "refused: $?"
rm .git/hooks/pre-commit .git/hooks/commit-msg .git/hooks/pre-rebase

title branches
git switch -c feature HEAD~1 2>&1
echo feature > feature
git add feature
git commit -m 'a feature'
git switch main 2>&1
git merge --no-edit feature
git log --graph --oneline
git switch -c conflict HEAD~1 2>&1
sed -i 's/five/cinq/' numbers
git commit -qam cinq
git switch -q main
sed -i 's/five/fünf/' numbers
git commit -qam fünf
git merge conflict 2>&1 || echo "conflict: $?"
git diff
git checkout --theirs numbers 2>&1
git commit -qam 'merged'

title rebase
git switch -q -c rebased HEAD~2
for i in 1 2 3; do echo $i > r$i; git add r$i; git commit -qm "r$i"; done
GIT_SEQUENCE_EDITOR='sed -i 2s/pick/squash/' GIT_EDITOR='sed -i "1s/.*/squashed/"' git rebase -i HEAD~3 2>&1 | tr '\r' '\n'
git log --oneline -4
git cherry-pick main~1 2>&1 || git cherry-pick --abort

title stash
echo stashed >> numbers
git stash push -m kept
git stash list
git stash pop
git checkout numbers 2>&1

title configuration
git config alias.say '!echo "alias: $1" #'
git say argument
git -c alias.last='log -1 --format=%s' last
echo 'secret -crlf filter=turn' > .gitattributes
git config filter.turn.clean 'tr a-m n-z'
git config filter.turn.smudge 'tr n-z a-m'
echo abcdef > secret
git add secret
git cat-file -p :secret
rm secret
git checkout secret 2>&1
cat secret
GIT_PAGER='sed s/^/paged:/' git -p log -2 --format=%s
LESS=FRX PAGER=cat git --paginate branch

title grep
git grep -n deux
git grep -P 'l(?=ine 1[0-3]\b)' src/long.txt
git log --perl-regexp --grep 'f(?:ea)' --format=%s
git grep -E 'line (55|66) ' | sort

title worktree
git worktree add ../other feature 2>&1
git -C ../other status --short --branch
git worktree list | sed "s|$HOME||g"
git worktree remove ../other

title remote
git clone --bare . ../bare.git 2>&1
git remote add origin "$HOME/bare.git"
git push origin rebased:pushed 2>&1 | sed "s|$HOME||g"
git clone -q ../bare.git ../clone
git -C ../clone log --oneline -3 origin/pushed
git fetch origin 2>&1 | sed "s|$HOME||g"
git submodule add ../bare.git module 2>&1 | sed "s|$HOME||g"
git submodule status
git commit -qam submodule

title objects
git gc 2>&1
git count-objects -v | grep -v size
git fsck --strict 2>&1
git archive --format=tar HEAD src | tar t
git archive --format=tar.gz HEAD src | tar tz
git bundle create -q ../all.bundle --all
git bundle verify -q ../all.bundle
git ls-remote ../all.bundle
git rev-parse HEAD

title bisect
git bisect start main main~3 2>&1
git bisect run sh -c '! grep -q cinq numbers' 2>&1
git bisect reset 2>&1

title patches
git format-patch -1 main~3 --stdout | sed '$d'
git format-patch -o ../patches -2 rebased 2>&1 | sed "s|$HOME||g"
git switch -q -c applied rebased~2
git am ../patches/*.patch 2>&1
git log --oneline -3

title credentials
git config --global credential.helper 'cache --timeout 60'
printf 'protocol=https\nhost=example.org\nusername=someone\npassword=secret\n\n' | git credential approve
printf 'protocol=https\nhost=example.org\n\n' | git credential fill | sort
git credential-cache exit
