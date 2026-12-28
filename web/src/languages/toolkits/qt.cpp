#include <QApplication>
#include <QLabel>
#include <QLineEdit>
#include <QListWidget>
#include <QPushButton>
#include <QVBoxLayout>

int main(int argc, char **argv) {
    QApplication application(argc, argv);
    QWidget window;
    window.setWindowTitle("Hello from Qt");
    window.resize(420, 320);

    auto *layout = new QVBoxLayout(&window);
    auto *input = new QLineEdit;
    auto *button = new QPushButton("Add");
    auto *list = new QListWidget;
    input->setPlaceholderText("Something to do");
    layout->addWidget(new QLabel("<h2>To do</h2>"));
    layout->addWidget(input);
    layout->addWidget(button);
    layout->addWidget(list);

    auto add = [=] {
        if (!input->text().isEmpty()) list->addItem(input->text());
        input->clear();
    };
    QObject::connect(button, &QPushButton::clicked, add);
    QObject::connect(input, &QLineEdit::returnPressed, add);
    window.show();
    return application.exec();
}
