const FEATURES = [
  'Локальное шифрование: Argon2id + XChaCha20-Poly1305',
  'Модель merge: HLC + version vector, конфликты first-class',
  'Хранилище: единый зашифрованный vault',
  'Установка на Android по QR и синхронизация по QR',
];

export default function App() {
  return (
    <main className="shell">
      <section className="card">
        <h1>qr-vault</h1>
        <p className="subtitle">
          Локальный менеджер паролей. Без интернета, аккаунтов и облака.
        </p>
        <ul className="features">
          {FEATURES.map((feature) => (
            <li key={feature}>{feature}</li>
          ))}
        </ul>
        <p className="note">
          Каркас и ядро. UI и мобильная часть — по плану
          <code>docs/IMPLEMENTATION_PLAN.md</code>.
        </p>
      </section>
    </main>
  );
}
