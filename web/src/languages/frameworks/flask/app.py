from flask import Flask, redirect, render_template, request

app = Flask(__name__)
messages = ["Hello from Flask"]


@app.get("/")
def index():
    return render_template("index.html", messages=messages)


@app.post("/")
def add():
    messages.append(request.form["message"])
    return redirect("/")
