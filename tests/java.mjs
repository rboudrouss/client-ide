import { deepStrictEqual, match, ok, strictEqual } from 'node:assert';
import { startVm } from '../vm/vm.mjs';

const [out] = process.argv.slice(2);
const HOOK = 'sh /mnt/hook/native-programs post-commit';
const PLAIN = '/usr/lib/jvm/java-25-openjdk/bin';
const ARCHIVE = '/usr/lib/jvm/java-25-openjdk/lib/server/classes.jsa';
const { vm, run, check } = await startVm({ out, packages: ['openjdk25', 'openjdk21-jre-headless'], mounts: { '/mnt/hook': 'guest', '/mnt/java': 'guest/java' } });

let failures = 0;
const test = async (name, body) => {
  try {
    console.log(`ok   ${name}${await body() ?? ''}`);
  } catch (error) {
    failures++;
    console.log(`FAIL ${name}\n${error.message}`);
  }
};
const flags = async (command) => (await check(command)).stdout;
const results = ({ exitCode, stdout, stderr }) => ({ exitCode, stdout, stderr });

const COMMANDS = {
  'a compilation': 'javac -d compiled Usual.java; ls compiled',
  'a program': 'java -cp compiled Usual; echo $?',
  'a source': 'java Usual.java one two',
  'errors': 'javac Mistakes.java',
  'a version': 'java -version',
  'a wrong option': 'java -XX:+NoSuchOption Usual',
  'help': 'javac --help; java --help',
  'an exit status': `printf 'class Exit { public static void main(String[] args) { System.err.println(args.length); System.exit(3); } }' > Exit.java; java Exit.java 'a b' '' c`,
};
await check('cp /mnt/java/*.java .');
const before = {};
for (const [name, command] of Object.entries(COMMANDS)) before[name] = await run(command);
await check(`cp ${ARCHIVE} /tmp/before.jsa`);
await check(`mkdir -p /usr/lib/client-ide && cp -r /opt/wasm/guest/java /usr/lib/client-ide/java && ${HOOK} && ${HOOK}`, { user: 'root' });

await test('the programs are replaced', async () => {
  strictEqual(await flags(`readlink ${ARCHIVE}`), '/usr/lib/client-ide/java/classes.jsa\n');
  match(await flags('java -Xlog:cds -version'), /classes\.jsa/);
  match(await flags('java -Xlog:class+load -version'), /java\.lang\.String source: shared objects file/);
  strictEqual(await flags(`cmp ${PLAIN}/java /usr/lib/client-ide/java/launcher && ls ${PLAIN}/*.jdk`), `${PLAIN}/java.jdk\n${PLAIN}/javac.jdk\n`);
});
for (const [name, command] of Object.entries(COMMANDS)) {
  await test(name, async () => {
    const after = await run(command);
    deepStrictEqual(results(after), results(before[name]));
    return `: ${Math.round(after.ms)} ms, ${Math.round(before[name].ms)} before`;
  });
}
await test('the options of the user win', async () => {
  const chosen = async (command) => (await flags(`${command} -XX:+PrintFlagsFinal -version 2>/dev/null | grep -E ' (UseSerialGC|UseG1GC) .*true' | awk '{ print $2 }'`)).trim();
  strictEqual(await chosen('java'), 'UseSerialGC');
  strictEqual(await chosen('java -XX:+UseG1GC'), 'UseG1GC');
  strictEqual(await chosen('java -cp x.java'), 'UseSerialGC');
});
await test('another version of Java has the launcher too', async () => {
  const { stderr } = await run('/usr/lib/jvm/java-21-openjdk/bin/java -version');
  match(stderr, /openjdk version "21/);
  ok(!/warning/i.test(stderr), stderr);
});
await test('an update is followed, and a removal', async () => {
  await check(`cp ${PLAIN}/java.jdk ${PLAIN}/java && ${HOOK} && cmp ${PLAIN}/java /usr/lib/client-ide/java/launcher && java -version`, { user: 'root' });
  await check(`rm ${PLAIN}/java ${PLAIN}/javac && ${HOOK} && ! ls ${PLAIN}/*.jdk`, { user: 'root' });
});
await vm.stop();
process.exit(failures ? 1 : 0);
