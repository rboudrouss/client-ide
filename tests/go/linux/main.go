package main

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"os/user"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"syscall"
	"time"
)

var failed bool

func check(name string, ok bool, details ...any) {
	if !ok {
		failed = true
		fmt.Println("FAIL", name, details)
	}
}

func must[T any](value T, err error) T {
	if err != nil {
		panic(err)
	}
	return value
}

func files(executable string) {
	directory := must(os.MkdirTemp("", "go"))
	os.Chdir(directory)
	check("the directory is changed", must(os.Getwd()) == directory)
	check("executable", filepath.IsAbs(executable) && must(os.Stat(executable)).Mode()&0100 != 0, executable)

	os.MkdirAll("a/b/c", 0700)
	check("mode of a directory", must(os.Stat("a/b")).Mode() == fs.ModeDir|0700)
	const many = 500
	for i := range many {
		os.WriteFile(fmt.Sprintf("a/f%03d", i), []byte("hello"), 0640)
	}
	entries := must(os.ReadDir("a"))
	check("a directory is read", len(entries) == many+1 && entries[0].IsDir() && entries[many].Name() == "f499", len(entries))

	os.Symlink("f000", "a/link")
	check("symbolic link", must(os.Readlink("a/link")) == "f000" && must(os.Lstat("a/link")).Mode()&fs.ModeSymlink != 0)
	os.Link("a/f000", "a/hard")
	check("hard link", os.SameFile(must(os.Stat("a/f000")), must(os.Stat("a/hard"))))
	os.Rename("a/f001", "a/renamed")
	_, err := os.Stat("a/f001")
	check("rename", errors.Is(err, fs.ErrNotExist), err)
	date := time.Unix(1000, 5)
	os.Chtimes("a/renamed", date, date)
	os.Truncate("a/renamed", 2)
	os.Chtimes("a/renamed", time.Time{}, date)
	info := must(os.Stat("a/renamed"))
	check("dates and size", info.ModTime().Equal(date) && info.Size() == 2, info.ModTime(), info.Size())

	file := must(os.OpenFile("lock", os.O_CREATE|os.O_RDWR, 0666))
	file.WriteString("0123456789")
	at := make([]byte, 3)
	file.ReadAt(at, 4)
	check("read at an offset", string(at) == "456")
	check("lock", syscall.Flock(int(file.Fd()), syscall.LOCK_EX) == nil)
	check("a second lock waits", syscall.Flock(int(must(os.Open("lock")).Fd()), syscall.LOCK_SH|syscall.LOCK_NB) == syscall.EWOULDBLOCK)
	mapped, err := syscall.Mmap(int(file.Fd()), 0, 10, syscall.PROT_READ, syscall.MAP_SHARED)
	check("mapped file", err == nil && string(mapped) == "0123456789", err)

	check("removal", os.RemoveAll(directory) == nil)
	os.Chdir("/")
}

func processes(executable string) {
	output := string(must(exec.Command("sh", "-c", "echo $0 $1; echo error >&2", "a", "b").CombinedOutput()))
	check("output", output == "a b\nerror\n", output)

	child := exec.Command(executable, "echo")
	child.Stdin = strings.NewReader(strings.Repeat("x", 300000))
	echoed, err := child.Output()
	check("pipes and exit code", len(echoed) == 300000 && child.ProcessState.ExitCode() == 7, len(echoed), err)
	_, err = exec.Command("/missing").Output()
	check("missing program", errors.Is(err, fs.ErrNotExist), err)

	child = exec.Command("sh", "-c", "pwd; echo $X; cat <&3")
	child.Dir = "/usr"
	child.Env = []string{"X=1"}
	reader, writer, _ := os.Pipe()
	child.ExtraFiles = []*os.File{reader}
	writer.WriteString("extra")
	writer.Close()
	output = string(must(child.Output()))
	check("directory, environment and files", output == "/usr\n1\nextra", output)

	start := time.Now()
	deadline, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
	err = exec.CommandContext(deadline, "sleep", "5").Run()
	cancel()
	check("a process is killed", err != nil && time.Since(start) < 2*time.Second, err, time.Since(start))

	start = time.Now()
	var group sync.WaitGroup
	for range 5 {
		group.Go(func() { exec.Command("sleep", "0.5").Run() })
	}
	group.Wait()
	check("processes run together", time.Since(start) < 2*time.Second, time.Since(start))
}

func signals() {
	received := make(chan os.Signal, 1)
	signal.Notify(received, syscall.SIGUSR1, os.Interrupt)
	syscall.Kill(os.Getpid(), syscall.SIGUSR1)
	check("own signal", <-received == syscall.SIGUSR1)
	go exec.Command("sh", "-c", fmt.Sprint("sleep 0.1; kill -INT ", os.Getpid())).Run()
	check("signal of another process", <-received == os.Interrupt)
	go exec.Command("sh", "-c", fmt.Sprint("sleep 0.1; kill -USR1 ", os.Getpid())).Run()
	for busy := true; busy; runtime.Gosched() {
		select {
		case <-received:
			busy = false
		default:
		}
	}
	signal.Stop(received)
}

func network() {
	listener := must(net.Listen("tcp", "127.0.0.1:0"))
	go http.Serve(listener, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, "path ", r.URL.Path)
	}))
	response := must(http.Get("http://" + listener.Addr().String() + "/x"))
	body := string(must(io.ReadAll(response.Body)))
	check("HTTP", body == "path /x", body)
	check("user", must(user.Current()).Username != "")
	check("host's name", must(os.Hostname()) != "")
}

func waitingRead() {
	ended := make(chan bool)
	go func() {
		for lines := bufio.NewScanner(os.Stdin); lines.Scan(); {
		}
		close(ended)
	}()
	ticker := time.NewTicker(50 * time.Millisecond)
	for ticks := 0; ; ticks++ {
		select {
		case <-ticker.C:
		case <-ended:
			check("a read lets the others run", ticks > 5, ticks)
			return
		}
	}
}

type named interface{ Name() string }

func nilInLargeMap() {
	entries := map[named]int{}
	for i := range 5000 {
		entries[os.NewFile(^uintptr(0)>>1, fmt.Sprint(i))] = i
	}
	check("nil in a large map", entries[nil] == 0)
}

func main() {
	if len(os.Args) > 1 {
		io.Copy(os.Stdout, os.Stdin)
		os.Exit(7)
	}
	executable := must(os.Executable())
	files(executable)
	processes(executable)
	signals()
	network()
	nilInLargeMap()
	fmt.Println("ready")
	waitingRead()
	if failed {
		os.Exit(1)
	}
}
