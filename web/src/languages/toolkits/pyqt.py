import sys

from PyQt6.QtWidgets import QApplication, QLabel, QPushButton, QVBoxLayout, QWidget


class Window(QWidget):
    def __init__(self):
        super().__init__()
        self.setWindowTitle("Hello from PyQt")
        self.count = 0
        self.label = QLabel("Not clicked yet")
        button = QPushButton("Click me")
        button.clicked.connect(self.click)
        layout = QVBoxLayout(self)
        layout.addWidget(self.label)
        layout.addWidget(button)

    def click(self):
        self.count += 1
        self.label.setText(f"Clicked {self.count} times")


application = QApplication(sys.argv)
window = Window()
window.show()
sys.exit(application.exec())
