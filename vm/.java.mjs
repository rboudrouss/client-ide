import { startVm } from './vm.mjs';
import { nodeFs } from 'unkernel';
const [out, to] = process.argv.slice(2);
const { vm, run } = await startVm({ out, packages: ['openjdk25'], memoryMiB: 4096 });
await vm.mount('/mnt/to', nodeFs(to));
const step = async (c, o) => { const r = await run(c, o); console.log('$', c.slice(0, 200), r.exitCode, Math.round(r.ms), 'ms\n', r.stdout.slice(-1500), r.stderr.slice(-1500)); };
const J = '/usr/lib/jvm/java-25-openjdk';
await step(`cd; printf 'class A { public static void main(String[] a) { System.out.println("hi"); } }' > A.java; wc -l ${J}/lib/classlist; java -XX:+PrintFlagsFinal -version 2>/dev/null | grep -E "CompressedOops|CompactObj|UseCompressedClass"`);
await step(`cd; cat > W.java <<'X'
import java.util.*; import java.util.function.*; import java.util.stream.*; import java.io.*; import java.nio.file.*; import java.time.*; import java.util.concurrent.*;
public class W {
  sealed interface Shape permits Circle, Square {} record Circle(double r) implements Shape {} record Square(double s) implements Shape {}
  enum Color { RED, GREEN }
  static <T extends Comparable<T>> T max(List<? extends T> l) { T m = null; for (T t : l) if (m == null || t.compareTo(m) > 0) m = t; return m; }
  static double area(Shape s) { return switch (s) { case Circle(double r) -> Math.PI * r * r; case Square q -> q.s() * q.s(); }; }
  @FunctionalInterface interface F { int of(int a) throws IOException; }
  public static void main(String... args) throws Exception {
    var map = new TreeMap<String, List<Integer>>(); for (var w : "a bb cc ddd".split(" ")) map.computeIfAbsent(w, k -> new ArrayList<>()).add(w.length());
    System.out.println(map + " " + IntStream.range(0, 9).boxed().collect(Collectors.groupingBy(i -> i % 3)) + max(List.of(1, 2)) + area(new Circle(1)) + Color.valueOf("RED"));
    F f = x -> x + 1; try (var in = new Scanner("1 2")) { System.out.printf("%d %.2f %s%n", f.of(in.nextInt()), 1.5, LocalDate.of(2026, 1, 1)); } catch (IOException | RuntimeException e) { e.printStackTrace(); }
    String text = """
      block %s
      """.formatted("x"); outer: for (int i = 0; i < 3; i++) { do { if (i == 1) continue outer; } while (false); } Runnable r = new Runnable() { public void run() { synchronized (this) { System.out.print(text); } } }; r.run();
    var pool = Executors.newFixedThreadPool(2); System.out.println(pool.submit(() -> 42).get()); pool.shutdown(); int[] n = {3, 1}; Arrays.sort(n); assert n[0] == 1;
  }
}
X
printf 'class E { int a() { return "x"; } void b() { undefined(); int c } }' > E.java
java -XX:DumpLoadedClassList=1.lst -m jdk.compiler/com.sun.tools.javac.Main W.java; java -XX:DumpLoadedClassList=2.lst W.java; java -XX:DumpLoadedClassList=3.lst W; java -XX:DumpLoadedClassList=4.lst -m jdk.compiler/com.sun.tools.javac.Main E.java; wc -l *.lst; cat ${J}/lib/classlist ?.lst | grep -v "W\\b\\|LambdaForm\\|^#\\|^@" | sort -u > all.lst; wc -l all.lst; tail -3 1.lst; grep "^@" 1.lst | head -3`);
await step(`cd; cp ${J}/lib/server/classes.jsa /tmp/old.jsa; cat ${J}/lib/classlist ?.lst | grep -v "^#\\|^[WE]\\b\\|source:\\|^@lambda-proxy [WE]\\b\\|^@cp [WE]\\b" | sed '/^[^@]/s/ .*//' | awk '{ k = $1 == "@cp" ? $1 $2 : $0 } !seen[k]++' > all.lst; wc -l all.lst; java -XX:+UseSerialGC -Xshare:dump -XX:SharedClassListFile=all.lst -XX:SharedArchiveFile=/tmp/new.jsa 2>&1 | tail -5; ls -la /tmp/new.jsa; gzip -k9 /tmp/new.jsa; ls -la /tmp/new.jsa.gz; cp /tmp/new.jsa /mnt/to/classes.jsa`);
await step(`cp /tmp/new.jsa ${J}/lib/server/classes.jsa; ls -la ${J}/lib/server/classes.jsa`, { user: 'root' });
for (const o of ['', '-XX:+NeverActAsServerClassMachine', '-XX:+UnlockDiagnosticVMOptions -XX:ArchiveRelocationMode=0 -XX:+NeverActAsServerClassMachine']) for (const c of ['-m jdk.compiler/com.sun.tools.javac.Main A.java', 'A.java', 'A', 'W.java']) { await run(`cd; java ${o} ${c}`); await step(`cd; time java ${o} ${c} > /dev/null`); }
await step(`cd; java -Xlog:class+load -XX:+NeverActAsServerClassMachine -m jdk.compiler/com.sun.tools.javac.Main A.java | grep -v "shared objects" | head; java -Xlog:cds -version | head`);
await vm.stop(); process.exit();
