import { nodeFs } from 'unkernel';
import { startVm } from './vm.mjs';

const [out, sources, target] = process.argv.slice(2);
const JAVAC = '-m jdk.compiler/com.sun.tools.javac.Main';
const { vm, check } = await startVm({ out, packages: ['openjdk25'], memoryMiB: 4096, mounts: { '/mnt/sources': sources } });
await vm.mount('/mnt/target', nodeFs(target));
await check(`
  set -e
  cd ~
  home=/usr/lib/jvm/java-25-openjdk
  cp /mnt/sources/*.java .
  java -XX:DumpLoadedClassList=compiler ${JAVAC} Usual.java
  java -XX:DumpLoadedClassList=mistakes ${JAVAC} Mistakes.java || true
  java -XX:DumpLoadedClassList=source Usual.java
  java -XX:DumpLoadedClassList=program Usual
  cat $home/lib/classlist compiler mistakes source program |
    grep -v '^#\\|source:\\|^\\(@lambda-proxy \\|@cp \\|\\)\\(Usual\\|Mistakes\\)\\b' |
    sed '/^[^@]/s/ .*//' |
    awk '{ key = $1 == "@cp" ? $1 $2 : $0 } !seen[key]++' > classes
  java -XX:+UseSerialGC -Xshare:dump -XX:SharedClassListFile=classes -XX:SharedArchiveFile=/mnt/target/classes.jsa
  sed -n '/^P:openjdk25-jre-headless$/,/^$/s/^V://p' /lib/apk/db/installed > /mnt/target/version
`);
await vm.stop();
process.exit(0);
