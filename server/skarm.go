package main

import (
	"encoding/json"
	"fmt"
	"os"
	"time"
)

// skarm ritar rutan på serverns egen skärm: adress och parkod.
func skarm(kodfil string) {
	var forra string
	for {
		bild := skarmbild(kodfil)
		if bild != forra {
			fmt.Print("\033[2J\033[H\033[?25l", bild)
			forra = bild
		}
		time.Sleep(2 * time.Second)
	}
}

func skarmbild(kodfil string) string {
	const lime, vit, gra, slut = "\033[1;92m", "\033[1;97m", "\033[37m", "\033[0m"
	ip, _ := natverk()
	ut := "\n\n" + lime + "    XG  " + vit + "xhu gaming server" + slut + "\n\n"
	if ip == "" {
		return ut + gra + "    Inget nätverk. Sätt i nätverkskabeln." + slut + "\n"
	}
	ut += gra + "    Öppna i mobilen eller datorn:\n\n" +
		vit + "      http://" + ip + "\n" +
		"      http://" + varddatorn() + ".local\n\n" + slut
	var k visadKod
	b, err := os.ReadFile(kodfil)
	if err != nil || json.Unmarshal(b, &k) != nil || len(k.Kod) != 6 {
		return ut + gra + "    Startar ..." + slut + "\n"
	}
	return ut + gra + "    Kod för att para:\n\n" + lime + "      " + k.Kod[:3] + " " + k.Kod[3:] + "\n\n" + slut +
		gra + "    Koden gäller till " + k.Utgar.Local().Format("15:04") + "\n" + slut
}
