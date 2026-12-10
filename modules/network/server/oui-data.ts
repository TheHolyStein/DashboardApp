// Representative OUI prefixes (first three MAC bytes, upper-case hex, no separators) with the vendor names that matter on a
// home network. This is a small static subset, NOT the IEEE registry: unknown prefixes simply show no vendor. To get the full
// ~2000+ list, replace the string below with lines of "PREFIX Vendor" generated from the IEEE oui.txt (same format).
export const OUI_DATA = `
00005E IANA
00000C Cisco
000142 Cisco
000393 Apple
000A27 Apple
000A95 Apple
0017F2 Apple
001CB3 Apple
001EC2 Apple
002500 Apple
3C0754 Apple
A45E60 Apple
F01898 Apple
0000F0 Samsung
001247 Samsung
001632 Samsung
8C7712 Samsung
000E58 Sonos
347E5C Sonos
48A6B8 Sonos
5CAAFD Sonos
7828CA Sonos
949F3E Sonos
B8E937 Sonos
001788 Philips Hue
ECB5FA Philips Hue
B827EB Raspberry Pi
DCA632 Raspberry Pi
E45F01 Raspberry Pi
D83ADD Raspberry Pi
28CDC1 Raspberry Pi
2CCF67 Raspberry Pi
240AC4 Espressif
246F28 Espressif
30AEA4 Espressif
3C71BF Espressif
5CCF7F Espressif
600194 Espressif
840D8E Espressif
84CCA8 Espressif
8CAAB5 Espressif
A020A6 Espressif
A4CF12 Espressif
B4E62D Espressif
BCDDC2 Espressif
C44F33 Espressif
CC50E3 Espressif
D8A01D Espressif
DC4F22 Espressif
ECFABC Espressif
00040E AVM Fritz!Box
3CA62F AVM Fritz!Box
7CFF4D AVM Fritz!Box
C80E14 AVM Fritz!Box
246511 AVM Fritz!Box
3810D5 AVM Fritz!Box
2C91AB AVM Fritz!Box
DC396F AVM Fritz!Box
E8DF70 AVM Fritz!Box
002719 TP-Link
14CC20 TP-Link
50C7BF TP-Link
EC086B TP-Link
F4F26D TP-Link
18A6F7 TP-Link
30B5C2 TP-Link
A0F3C1 TP-Link
647002 TP-Link
00095B Netgear
000FB5 Netgear
00146C Netgear
001B2F Netgear
001E2A Netgear
0024B2 Netgear
204E7F Netgear
A021B7 Netgear
C03F0E Netgear
00156D Ubiquiti
002722 Ubiquiti
0418D6 Ubiquiti
24A43C Ubiquiti
44D9E7 Ubiquiti
687251 Ubiquiti
788A20 Ubiquiti
802AA8 Ubiquiti
DC9FDB Ubiquiti
F09FC2 Ubiquiti
FCECDA Ubiquiti
001132 Synology
00089B QNAP
245EBE QNAP
00FC8B Amazon
0C47C9 Amazon
34D270 Amazon
40B4CD Amazon
44650D Amazon
6837E9 Amazon
74C246 Amazon
A002DC Amazon
FC65DE Amazon
F0272D Amazon
3C5AB4 Google
F4F5D8 Google
546009 Google
001A11 Google
44070B Google
18B430 Nest
641666 Nest
286C07 Xiaomi
34CE00 Xiaomi
640980 Xiaomi
7811DC Xiaomi
8CBEBE Xiaomi
F8A45F Xiaomi
000C29 VMware
005056 VMware
080027 VirtualBox
0001E6 HP
000BCD HP
0017A4 HP
00065B Dell
001422 Dell
180373 Dell
0003FF Microsoft
000D3A Microsoft
281878 Microsoft
0009BF Nintendo
0017AB Nintendo
00014A Sony
0013A9 Sony
001C62 LG
00E0FC Huawei
000C6E ASUS
00112F ASUS
00055D D-Link
000D88 D-Link
001150 Belkin
001BA9 Brother
001E8F Canon
0026AB Epson
0002B3 Intel
000347 Intel
001302 Intel
`;
