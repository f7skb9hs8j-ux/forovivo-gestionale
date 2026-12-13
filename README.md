# forovivo-gestionale
WAGLIU FOCUS

App di inventario del ristorante ForoVivo: carico dalle fatture, scarico dal report della sera, magazzino e bar.

Si apre da https://f7skb9hs8j-ux.github.io/forovivo-gestionale/ e si installa sul telefono dalla schermata Home.

I dati non sono in questo repository: stanno su Firebase e si vedono solo dopo l'accesso con email e password.

## Regole di accesso
Le regole di Firestore sono in `firestore.rules`: si incollano nella console di Firebase (Firestore → Regole). Per ogni persona del personale si crea a mano, sempre dalla console, il documento `staff/<sua email>`: le email non stanno in questo repository.

## Prove
`cd prove && npm install && npm run prova` prova l'app vera contro un Firebase finto. Le stesse prove girano su GitHub a ogni modifica.
