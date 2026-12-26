/** Nama file unduhan yang seragam dan tanpa spasi. Paket pacman sudah bernama benar. */
import { basename } from 'node:path'
const name = basename(process.argv[2])
console.log(name.endsWith('.exe') ? `pi-desktop_${name.match(/\d+\.\d+\.\d+/)[0]}_windows_x64-setup.exe` : name)
