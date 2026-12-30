import java.io.*;
import java.nio.file.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.*;
import java.util.stream.*;

public class Usual {
  sealed interface Shape permits Circle, Square {}
  record Circle(double radius) implements Shape {}
  record Square(double side) implements Shape {}
  enum Color { RED, GREEN }
  @FunctionalInterface interface Step { int from(int n) throws IOException; }

  static <T extends Comparable<T>> T largest(List<? extends T> values) {
    T largest = null;
    for (T value : values) if (largest == null || value.compareTo(largest) > 0) largest = value;
    return largest;
  }

  static double area(Shape shape) {
    return switch (shape) {
      case Circle(double radius) -> Math.PI * radius * radius;
      case Square square -> square.side() * square.side();
    };
  }

  public static void main(String... args) throws Exception {
    var words = new TreeMap<Integer, List<String>>();
    for (String word : "one two three".split(" ")) words.computeIfAbsent(word.length(), (key) -> new ArrayList<>()).add(word);
    System.out.println(words + " " + largest(List.of(1, 2)) + " " + area(new Circle(1)) + " " + Color.valueOf("RED"));
    System.out.println(IntStream.range(0, 9).boxed().collect(Collectors.groupingBy((n) -> n % 3, Collectors.counting())));
    System.out.println(Stream.of("b", "a").sorted(Comparator.reverseOrder()).map(String::toUpperCase).collect(Collectors.joining(", ")));
    Step step = (n) -> n + 1;
    try (Scanner numbers = new Scanner("1 2")) {
      System.out.printf("%d %.2f %s%n", step.from(numbers.nextInt()), 1.5, LocalDate.of(2026, 1, 1));
    } catch (IOException | RuntimeException error) {
      error.printStackTrace();
    }
    String text = """
      block of %s
      """.formatted("text");
    Runnable print = new Runnable() {
      @Override public void run() {
        synchronized (this) {
          System.out.print(text);
        }
      }
    };
    print.run();
    ExecutorService pool = Executors.newFixedThreadPool(2);
    System.out.println(pool.submit(() -> 42).get());
    pool.shutdown();
    Path file = Files.createTempFile("usual", ".txt");
    Files.writeString(file, "one\ntwo\n");
    try (BufferedReader reader = new BufferedReader(new FileReader(file.toFile()))) {
      outer:
      for (String line; (line = reader.readLine()) != null;) {
        do {
          if (line.isEmpty()) continue outer;
        } while (false);
        System.out.println(line);
      }
    }
    Files.delete(file);
    int[] numbers = {3, 1, 2};
    Arrays.sort(numbers);
    assert numbers[0] == 1;
    System.out.println(new Random(1).nextInt(10) + Arrays.toString(numbers) + new StringBuilder("abc").reverse());
  }
}
