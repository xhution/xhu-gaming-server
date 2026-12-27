package main

import "fmt"

// Kort är servern som ett färdigt kort, så att xhu Portal och xhu Mobil bara
// behöver rita texten och inte räkna något själva.
type Kort struct {
	ID     string    `json:"id"`
	Rubrik string    `json:"rubrik"`
	Lage   string    `json:"lage"` // "ok" eller "varning"
	Text   string    `json:"text"`
	Lank   string    `json:"lank"`
	Rader  []Kortrad `json:"rader"`
}

type Kortrad struct {
	Namn  string `json:"namn"`
	Varde string `json:"varde"`
}

func procent(m Matt) int {
	if m.Totalt == 0 {
		return 0
	}
	return int(100 * m.Anvant / m.Totalt)
}

func gorKort(id string, s Status) Kort {
	k := Kort{ID: id, Rubrik: s.Namn, Lage: "ok", Text: "Allt fungerar", Lank: "http://" + s.Adress}
	varna := func(t string) {
		if k.Lage == "ok" {
			k.Lage, k.Text = "varning", t
		}
	}
	if p := procent(s.Disk); p >= 90 {
		varna(fmt.Sprintf("Disken är %d %% full", p))
	}
	if s.Natstrom != nil && !*s.Natstrom {
		varna("Går på batteri")
	}
	if s.CPUGrader >= 95 || (s.GPU != nil && s.GPU.Grader >= 92) {
		varna("Servern är mycket varm")
	}
	k.Rader = []Kortrad{
		{"Processor", grader(s.CPUProcent, s.CPUGrader)},
		{"Minne", fmt.Sprintf("%d %%", procent(s.Minne))},
		{"Disk", fmt.Sprintf("%d %%", procent(s.Disk))},
	}
	if s.GPU != nil {
		k.Rader = append(k.Rader, Kortrad{"Grafik", grader(s.GPU.Procent, s.GPU.Grader)})
	}
	return k
}

func grader(proc, g int) string {
	if g == 0 {
		return fmt.Sprintf("%d %%", proc)
	}
	return fmt.Sprintf("%d %%, %d °C", proc, g)
}
