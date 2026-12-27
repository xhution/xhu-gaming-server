package main

import (
	"bufio"
	"context"
	"encoding/json"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

type Matt struct {
	Anvant uint64 `json:"anvant"`
	Totalt uint64 `json:"totalt"`
}

type GPU struct {
	Namn      string `json:"namn"`
	Drivrutin string `json:"drivrutin"`
	Grader    int    `json:"grader"`
	Procent   int    `json:"procent"`
	Minne     Matt   `json:"minne"`
}

type Status struct {
	Namn        string          `json:"namn"`
	Version     string          `json:"version"`
	Adress      string          `json:"adress"`
	MAC         string          `json:"mac"`
	UppeSek     int64           `json:"uppe_sek"`
	CPUProcent  int             `json:"cpu_procent"`
	CPUGrader   int             `json:"cpu_grader,omitempty"`
	Minne       Matt            `json:"minne"`
	Disk        Matt            `json:"disk"`
	GPU         *GPU            `json:"gpu,omitempty"`
	Batteri     *int            `json:"batteri,omitempty"`
	Natstrom    *bool           `json:"natstrom,omitempty"`
	Uppdatering json.RawMessage `json:"uppdatering,omitempty"`
}

// matare läser av datorn var femte sekund, så att många som tittar samtidigt
// inte kostar mer än en.
type matare struct {
	mu                 sync.Mutex
	senast             Status
	cpuJobb, cpuTotalt uint64
}

func (m *matare) kor(ctx context.Context) {
	t := time.NewTicker(5 * time.Second)
	defer t.Stop()
	for {
		m.las(ctx)
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
	}
}

func (m *matare) hamta() Status {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.senast
}

func rad(fil string) string {
	b, _ := os.ReadFile(fil)
	return strings.TrimSpace(string(b))
}

func tal(fil string) (int, bool) {
	n, err := strconv.Atoi(rad(fil))
	return n, err == nil
}

func (m *matare) las(ctx context.Context) {
	s := Status{Version: version, Namn: varddatorn()}
	s.Adress, s.MAC = natverk()

	if f := strings.Fields(rad("/proc/uptime")); len(f) > 0 {
		sek, _ := strconv.ParseFloat(f[0], 64)
		s.UppeSek = int64(sek)
	}
	jobb, totalt := cpuTid()
	if m.cpuTotalt > 0 && totalt > m.cpuTotalt {
		s.CPUProcent = int(100 * (jobb - m.cpuJobb) / (totalt - m.cpuTotalt))
	}
	m.cpuJobb, m.cpuTotalt = jobb, totalt
	s.CPUGrader = cpuGrader()
	s.Minne = minne()

	var fs syscall.Statfs_t
	if syscall.Statfs("/var", &fs) == nil {
		b := uint64(fs.Bsize)
		s.Disk = Matt{Anvant: (fs.Blocks - fs.Bfree) * b, Totalt: fs.Blocks * b}
	}
	s.GPU = gpu(ctx)
	stromkallor(&s)
	if b, err := os.ReadFile("/var/lib/xhu-update/status.json"); err == nil && json.Valid(b) {
		s.Uppdatering = b
	}

	m.mu.Lock()
	m.senast = s
	m.mu.Unlock()
}

func varddatorn() string {
	n, _ := os.Hostname()
	n, _, _ = strings.Cut(n, ".")
	return n
}

// natverk ger adressen på det kort som har vägen ut. Inget skickas: en
// UDP-"anslutning" väljer bara väg.
func natverk() (ip, mac string) {
	c, err := net.Dial("udp4", "192.0.2.1:9")
	if err != nil {
		return "", ""
	}
	defer c.Close()
	lokal := c.LocalAddr().(*net.UDPAddr).IP
	kort, _ := net.Interfaces()
	for _, k := range kort {
		adr, _ := k.Addrs()
		for _, a := range adr {
			if n, ok := a.(*net.IPNet); ok && n.IP.Equal(lokal) {
				return lokal.String(), k.HardwareAddr.String()
			}
		}
	}
	return lokal.String(), ""
}

func cpuTid() (jobb, totalt uint64) {
	forsta, _, _ := strings.Cut(rad("/proc/stat"), "\n")
	f := strings.Fields(forsta)
	if len(f) < 9 {
		return 0, 0
	}
	for i, v := range f[1:9] { // guest räknas redan in i user
		n, _ := strconv.ParseUint(v, 10, 64)
		totalt += n
		if i != 3 && i != 4 { // idle och iowait
			jobb += n
		}
	}
	return jobb, totalt
}

func cpuGrader() int {
	kort, _ := filepath.Glob("/sys/class/hwmon/hwmon*")
	for _, k := range kort {
		if n := rad(k + "/name"); n == "coretemp" || n == "k10temp" {
			if g, ok := tal(k + "/temp1_input"); ok {
				return g / 1000
			}
		}
	}
	return 0
}

func minne() (m Matt) {
	f, err := os.Open("/proc/meminfo")
	if err != nil {
		return
	}
	defer f.Close()
	v := map[string]uint64{}
	for s := bufio.NewScanner(f); s.Scan(); {
		if d := strings.Fields(s.Text()); len(d) >= 2 {
			n, _ := strconv.ParseUint(d[1], 10, 64)
			v[d[0]] = n * 1024
		}
	}
	m.Totalt = v["MemTotal:"]
	m.Anvant = m.Totalt - v["MemAvailable:"]
	return
}

func gpu(ctx context.Context) *GPU {
	c, avbryt := context.WithTimeout(ctx, 4*time.Second)
	defer avbryt()
	ut, err := exec.CommandContext(c, "nvidia-smi",
		"--query-gpu=name,driver_version,temperature.gpu,utilization.gpu,memory.used,memory.total",
		"--format=csv,noheader,nounits").Output()
	if err != nil {
		return nil
	}
	return tolkaGPU(string(ut))
}

func tolkaGPU(ut string) *GPU {
	forsta, _, _ := strings.Cut(strings.TrimSpace(ut), "\n")
	f := strings.Split(forsta, ",")
	if len(f) != 6 {
		return nil
	}
	n := func(i int) int { v, _ := strconv.Atoi(strings.TrimSpace(f[i])); return v }
	return &GPU{
		Namn: strings.TrimSpace(f[0]), Drivrutin: strings.TrimSpace(f[1]),
		Grader: n(2), Procent: n(3),
		Minne: Matt{Anvant: uint64(n(4)) << 20, Totalt: uint64(n(5)) << 20},
	}
}

func stromkallor(s *Status) {
	kallor, _ := filepath.Glob("/sys/class/power_supply/*")
	for _, k := range kallor {
		switch rad(k + "/type") {
		case "Battery":
			if rad(k+"/scope") == "Device" { // mus eller handkontroll
				continue
			}
			if n, ok := tal(k + "/capacity"); ok {
				s.Batteri = &n
			}
		case "Mains":
			if n, ok := tal(k + "/online"); ok {
				pa := n == 1
				s.Natstrom = &pa
			}
		}
	}
}
