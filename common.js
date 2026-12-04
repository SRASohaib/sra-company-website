
const navItems = [
  ["Home", "index.html"],
  ["About", "about.html"],
  ["AMC Plans", "index.html#amc"],
  ["Services", "services.html"],
  ["Contact", "contact.html"]
];

const current = location.pathname.split("/").pop() || "index.html";

document.getElementById("site-header").innerHTML = `
<header class="site-header">
  <a class="brand" href="index.html">
    <span class="brand-mark">S</span>
    <span>SRA <b>COMPANY</b>
      <small>COMPLETE APPLIANCE CARE</small>
    </span>
  </a>

  <button class="menu-toggle" aria-label="Toggle navigation" aria-expanded="false">☰</button>

  <nav class="main-nav">
    ${navItems.map(([name, url]) => {
      const page = url.split("#")[0];
      const hash = url.includes("#") ? url.substring(url.indexOf("#")) : "";
      const active = current === page &&
        (hash ? location.hash === hash : !location.hash);

      return `<a class="${active ? "active" : ""}" href="${url}">${name}</a>`;
    }).join("")}

    <a class="nav-cta" href="booking.html">Book Now</a>
    <a class="admin-link" href="admin.html">Admin</a>
  </nav>
</header>
`;

document.querySelector(".menu-toggle")?.addEventListener("click", () => {
  const nav = document.querySelector(".main-nav");
  const button = document.querySelector(".menu-toggle");

  nav.classList.toggle("open");
  button.setAttribute("aria-expanded", String(nav.classList.contains("open")));
});

// FOOTER
document.getElementById("site-footer").innerHTML = `
<footer class="site-footer">

  <div class="footer-top">

    <div>
      <a class="brand brand-footer" href="index.html">
        <span class="brand-mark">S</span>
        <span>SRA <b>COMPANY</b>
          <small>COMPLETE APPLIANCE CARE</small>
        </span>
      </a>

      <p>Professional multi-brand home appliance repair, installation, maintenance and AMC services.</p>
    </div>

    <div>
      <h4>Explore</h4>
      <a href="about.html">About us</a>
      <a href="index.html#amc">AMC Plans</a>
      <a href="services.html">Services</a>
    </div>

    <div>
      <h4>Customer Care</h4>
      <a href="booking.html">Book a service</a>
      <a href="complaint.html">Register complaint</a>
      <a href="contact.html">Contact us</a>
    </div>

    <div>
      <h4>Contact</h4>
      <a href="tel:8539013399">8539013399</a>
      <span>Proprietor: Sohaib Iqbal</span>
    </div>

  </div>

  <div class="footer-bottom">
    <span>© ${new Date().getFullYear()} SRA COMPANY. All rights reserved.</span>
    <span>Complete care for every appliance.</span>
  </div>

</footer>
`;
