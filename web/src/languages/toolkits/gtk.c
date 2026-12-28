#include <gtk/gtk.h>

static void clicked(GtkButton *button, gpointer label) {
    static int count;
    g_autofree char *text = g_strdup_printf("Clicked %d times", ++count);
    gtk_label_set_text(GTK_LABEL(label), text);
}

static void activate(GtkApplication *application) {
    GtkWidget *window = gtk_application_window_new(application);
    GtkWidget *box = gtk_box_new(GTK_ORIENTATION_VERTICAL, 12);
    GtkWidget *label = gtk_label_new("Not clicked yet");
    GtkWidget *button = gtk_button_new_with_label("Click me");
    gtk_widget_set_halign(box, GTK_ALIGN_CENTER);
    gtk_widget_set_valign(box, GTK_ALIGN_CENTER);
    gtk_box_append(GTK_BOX(box), label);
    gtk_box_append(GTK_BOX(box), button);
    g_signal_connect(button, "clicked", G_CALLBACK(clicked), label);
    gtk_window_set_title(GTK_WINDOW(window), "Hello from GTK");
    gtk_window_set_default_size(GTK_WINDOW(window), 420, 280);
    gtk_window_set_child(GTK_WINDOW(window), box);
    gtk_window_present(GTK_WINDOW(window));
}

int main(int argc, char **argv) {
    g_autoptr(GtkApplication) application = gtk_application_new("com.example.hello", G_APPLICATION_DEFAULT_FLAGS);
    g_signal_connect(application, "activate", G_CALLBACK(activate), NULL);
    return g_application_run(G_APPLICATION(application), argc, argv);
}
