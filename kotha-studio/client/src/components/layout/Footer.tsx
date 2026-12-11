import { Link } from 'react-router-dom';

export function Footer() {
  return (
    <footer className="footer">
      <div className="footer__top">
        <div className="footer__brand">
          <p className="footer__word">Kotha</p>
          <p className="mono">A blueprint becomes a room.</p>
          <p className="footer__blurb">
            Blueprint to room, drawn in Kathmandu.
          </p>
        </div>

        <div className="footer__cols">
          <div>
            <p className="footer__head mono">Sections</p>
            <a href="#blueprint">Blueprint</a>
            <a href="#room">Room</a>
            <a href="#workspace">Workspace</a>
            <a href="#showcase">Showcase</a>
            <a href="#studio">Studio</a>
            <a href="#account">Account</a>
          </div>
          <div>
            <p className="footer__head mono">Studio</p>
            <Link to="/signup" className="footer__link">
              Open a plan
            </Link>
            <Link to="/signin" className="footer__link">
              Sign in
            </Link>
            <a href="mailto:prajwalbasnet0219@gmail.com">prajwalbasnet0219@gmail.com</a>
            <a href="https://github.com/PrajwalBasnet0219" target="_blank" rel="noopener noreferrer">
              GitHub
            </a>
          </div>
          <div>
            <p className="footer__head mono">Outputs</p>
            <span>Print / PDF</span>
            <span>Dimensioned SVG</span>
            <span>Material schedule CSV</span>
            <span>JSON snapshot</span>
          </div>
        </div>
      </div>

      <div className="footer__rule" />

      <div className="footer__bottom">
        <p className="mono">© 2026 Kotha Studio · Gritfeat</p>
        <p className="mono">Kathmandu</p>
        <p className="mono">Print / PDF · SVG · CSV · JSON</p>
      </div>
    </footer>
  );
}
