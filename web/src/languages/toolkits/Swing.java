import java.awt.FlowLayout;
import javax.swing.JButton;
import javax.swing.JFrame;
import javax.swing.JLabel;
import javax.swing.SwingUtilities;

public class Swing {
    private static int count;

    public static void main(String[] args) {
        SwingUtilities.invokeLater(() -> {
            JFrame frame = new JFrame("Hello from Swing");
            JLabel label = new JLabel("Not clicked yet");
            JButton button = new JButton("Click me");
            button.addActionListener(event -> label.setText("Clicked " + ++count + " times"));
            frame.setLayout(new FlowLayout(FlowLayout.CENTER, 20, 60));
            frame.add(label);
            frame.add(button);
            frame.setSize(420, 240);
            frame.setDefaultCloseOperation(JFrame.EXIT_ON_CLOSE);
            frame.setVisible(true);
        });
    }
}
