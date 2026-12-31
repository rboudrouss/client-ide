import { startVm } from '../vm/vm.mjs';

const [out, ...wanted] = process.argv.slice(2);
const { vm, run, check } = await startVm({ out, packages: ['make', 'g++'] });
await check('mkdir -p /tmp/native /tmp/emulated && ln -s /opt/wasm/bin/make /tmp/native/make && cp -L /usr/bin/make /tmp/emulated/make', { user: 'root' });

const PROJECT = `
SOURCES := $(wildcard src/*.c)
OBJECTS := $(SOURCES:src/%.c=obj/%.o)
CFLAGS += -MMD -Isrc

app: $(OBJECTS)
	$(CC) -o $@ $^

obj/%.o: src/%.c | obj
	$(CC) $(CFLAGS) -c $< -o $@

obj:
	mkdir -p $@

-include $(OBJECTS:.o=.d)
`;
const CASES = {
  'a C project, then nothing to do, then a header that changes': [{
    'Makefile': PROJECT,
    'src/main.c': '#include "one.h"\nint printf(const char *, ...);\nint main(void) { return printf("%d\\n", one() + ONE) < 0; }\n',
    'src/one.c': '#include "one.h"\nint one(void) { return ONE; }\n',
    'src/one.h': '#define ONE 1\nint one(void);\n',
  }, 'make && ./app && make; sleep 1.1; sed -i s/1/20/ src/one.h; make && ./app; find . | sort'],
  'jobs in parallel': [{
    'Makefile': 'all: $(shell seq 60)\n%:\n\t@sleep 0.0$$(($@ % 7)); echo $@ >> $(LIST)\n',
  }, 'make -j 4 LIST=one && sort -n one | md5sum; make -j -l 50 -O LIST=/dev/stdout | sort | md5sum'],
  'functions': [{
    'Makefile': `
define twice
$(1) $(1)
endef
words := b a c a
$(info $(sort $(words)) $(words $(words)) $(call twice,x) $(patsubst %a,%z,$(words)) $(foreach w,$(words),<$w>))
$(info $(shell echo from a shell; exit 3) $(.SHELLSTATUS) $(abspath x/../y) $(realpath /usr/../usr/bin/make-nothing) $(dir a/b) $(basename c.d) $(suffix c.d))
$(info $(if $(filter a,$(words)),yes,no) $(let a b,1 2 3,$b $a) $(intcmp 1,2,less,same,more) $(file >written,text)$(file <written) $(origin CC) $(flavor words))
all: ; @echo $(MAKE_VERSION) $(MAKE_HOST) $(MAKELEVEL) $(SHELL) $(CURDIR) $(MAKEFLAGS)
`,
  }, 'make -k -s A=1; make -n; make --version'],
  'recursion shares the jobs': [{
    'Makefile': 'all: a b c\na b c: ; +$(MAKE) -C sub NAME=$@\nexport SEEN = $(MAKELEVEL)\n',
    'sub/Makefile': 'all: 1 2 3\n1 2 3: ; @sleep 0.02; echo $(NAME)-$@ $(SEEN) $(filter -j%,$(MAKEFLAGS))\n',
  }, 'make -j3 --no-print-directory | sort; make --no-print-directory; make -j2 --jobserver-style=pipe --no-print-directory | sort'],
  'errors': [{
    'Makefile': 'all: bad missing\nbad: ; @echo out; echo err >&2; exit 7\nignored: ; -false\nmissing: nothing.c\nkilled: ; @kill -9 $$$$\nabsent: ; no-such-command --x\ntarget: ; @echo partial > $@; false\n.DELETE_ON_ERROR:\n',
  }, 'make; echo $?; make -k; echo $?; make ignored; make killed; make absent; make target; ls; make -f nothing; make -C /nothing; make unknown'],
  'a makefile that is an error': [{ 'Makefile': 'all:\n    echo spaces\n' }, 'make'],
  'makefiles that are made': [{
    'Makefile': 'include generated.mk\nall: ; @echo $(VALUE) $(MAKE_RESTARTS)\ngenerated.mk: input ; @echo making $@; echo VALUE = $$(cat $<) > $@\n',
    'input': '42\n',
  }, 'make; make; sleep 1.1; echo 43 > input; make'],
  'one shell and other shells': [{
    'Makefile': '.ONESHELL:\nSHELL := /bin/sh\n.SHELLFLAGS := -euc\nall:\n\t@x=5\n\techo $$x\n\tcd /tmp\n\tpwd\n',
  }, 'make'],
  'old files, touched files and questions': [{
    'Makefile': 'out: a b ; cat a b > $@\n', 'a': 'a\n', 'b': 'b\n',
  }, 'make -q; echo $?; make; make -q; echo $?; sleep 1.1; touch a; make -W b -n; make -t; make; make -B; make -d | grep -c Considering; make -p | grep -c "^out:"'],
  'archives': [{
    'Makefile': 'lib.a: lib.a(one.o two.o)\n\tranlib $@\n(%): % ; $(AR) cr $@ $<\n', 'one.c': 'int one;\n', 'two.c': 'int two;\n',
  }, 'make 2>&1 | grep -v "^ar: creating"; make; ar t lib.a'],
  'a makefile from standard input': [{}, 'printf "all: ; @echo from stdin; cat\\n" | make -f -'],
  'grouped targets, patterns and secondary expansion': [{
    'Makefile': '.SECONDEXPANSION:\nall: x.1 y.2 z\nx.1 y.2 &: ; echo grouped; touch x.1 y.2\nz_deps = q\nz: $$($$@_deps) ; @echo z needs $^\nq: | w ; @echo q\nw: ; @echo w\n',
  }, 'make; make; make --shuffle=reverse -B'],
  'a long command': [{
    'Makefile': 'all: ; @echo $(foreach i,$(shell seq 9000),item-$i) | wc -c\n',
  }, 'make'],
  'an interruption': [{
    'Makefile': 'half: ; @echo begun; echo half > $@; sleep 5; echo never\n',
  }, '(make; echo "exit $?") & sleep 0.5; kill -TERM $(pgrep -x make); wait; ls'],
  'a signal that the parent ignores': [{
    'Makefile': 'all: ; @sleep 1; echo done\n',
  }, '(trap "" HUP; make; echo "exit $?") & sleep 0.5; kill -HUP $(pgrep -x make); wait'],
};

let failures = 0;
for (const [index, [name, [files, command]]] of Object.entries(CASES).entries()) {
  if (wanted.length && !wanted.some((part) => name.includes(part))) continue;
  const results = [];
  for (const version of ['emulated', 'native']) {
    const directory = `/tmp/${version}-${index}`;
    await check(`mkdir -p ${directory}/project`);
    for (const [path, content] of Object.entries(files)) await check(`cd ${directory}/project && mkdir -p "$(dirname ${path})" && cat > ${path}`, { input: content });
    const result = await run(`cd ${directory}/project; export PATH=/tmp/${version}:$PATH; (${command}) 2>&1`);
    results.push({ ...result, stdout: result.stdout.replaceAll(directory, '') });
  }
  const [emulated, native] = results;
  const isSame = emulated.exitCode === native.exitCode && emulated.stdout === native.stdout;
  if (!isSame) failures++;
  console.log(`${isSame ? 'ok  ' : 'FAIL'} ${name} (${emulated.ms.toFixed()} ms emulated, ${native.ms.toFixed()} ms native)`);
  if (!isSame) for (const { exitCode, stdout } of results) console.log(`exit ${exitCode}: ${stdout.slice(0, 1500)}`);
}
await vm.stop();
process.exit(failures ? 1 : 0);
