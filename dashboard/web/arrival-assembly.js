(function () {
  'use strict';

  var scheduled = false;
  var arrivalStarted = false;

  function add(nodes, node) {
    if (!node || nodes.indexOf(node) !== -1) return;
    nodes.push(node);
  }

  function addBodyUnits(nodes, body) {
    if (!body) return;

    Array.prototype.forEach.call(body.children, function (child) {
      if (child.classList.contains('muted')) return;

      if (child.classList.contains('grid')) {
        Array.prototype.forEach.call(child.children, function (item) {
          add(nodes, item);
        });
        return;
      }

      var expanded = false;
      Array.prototype.forEach.call(child.children, function (nested) {
        if (nested.classList.contains('grid')) {
          Array.prototype.forEach.call(nested.children, function (item) {
            add(nodes, item);
          });
          expanded = true;
        } else if (
          nested.classList.contains('verdict') ||
          nested.classList.contains('alert') ||
          nested.classList.contains('callout') ||
          nested.classList.contains('table-wrap') ||
          nested.classList.contains('chart-wrap') ||
          nested.classList.contains('heatmap') ||
          nested.classList.contains('run-meta') ||
          nested.classList.contains('guidance')
        ) {
          add(nodes, nested);
          expanded = true;
        }
      });

      if (!expanded) add(nodes, child);
    });
  }

  function build() {
    var main = document.getElementById('main');
    if (!main) return;

    var nodes = [];

    add(nodes, document.getElementById('banner'));

    var header = document.querySelector('.site-header');
    if (header) {
      add(nodes, header.querySelector('.brand'));
      add(nodes, header.querySelector('.header-controls'));
    }

    var nav = document.querySelector('.sections-nav');
    if (nav) {
      add(nodes, nav.querySelector('.sections-nav-label'));
      Array.prototype.forEach.call(nav.querySelectorAll('.sections-nav-link'), function (link) {
        add(nodes, link);
      });
    }

    Array.prototype.forEach.call(main.children, function (child) {
      if (child.id === 'loading' || child.classList.contains('muted')) return;

      if (child.classList.contains('section')) {
        add(nodes, child.querySelector(':scope > .section-head'));
        addBodyUnits(nodes, child.querySelector(':scope > .section-body'));
        return;
      }

      if (child.classList.contains('guidance-band')) {
        add(nodes, child);
      }
    });

    var footer = document.querySelector('.site-footer');
    if (footer) {
      Array.prototype.forEach.call(footer.children, function (child) {
        add(nodes, child);
      });
    }

    nodes.forEach(function (node, index) {
      node.classList.add('arrival-component');
      /* Every real component lands on the same clock. No cumulative delay for lower content. */
      node.style.setProperty('--assembly-delay', '0ms');

      var type = index % 4;
      var x = type === 0 ? -16 : type === 1 ? 16 : type === 2 ? -9 : 9;
      var y = index % 3 === 0 ? 10 : index % 3 === 1 ? -7 : 6;
      node.style.setProperty('--assembly-x', x + 'px');
      node.style.setProperty('--assembly-y', y + 'px');
    });
  }

  function schedule() {
    if (arrivalStarted || scheduled) return;
    scheduled = true;
    window.requestAnimationFrame(function () {
      scheduled = false;
      build();
    });
  }

  function startArrival() {
    arrivalStarted = true;
    build();
  }

  function resetArrival() {
    arrivalStarted = false;
    scheduled = false;
    build();
  }

  function init() {
    build();

    var main = document.getElementById('main');
    if (main && window.MutationObserver) {
      var observer = new MutationObserver(schedule);
      observer.observe(main, { childList: true, subtree: true });
    }

    var nav = document.querySelector('.sections-nav');
    if (nav && window.MutationObserver) {
      var navObserver = new MutationObserver(schedule);
      navObserver.observe(nav, { childList: true, subtree: true });
    }

    var banner = document.getElementById('banner');
    if (banner && window.MutationObserver) {
      var bannerObserver = new MutationObserver(schedule);
      bannerObserver.observe(banner, { childList: true, subtree: true });
    }

    window.addEventListener('qa-arrival-start', startArrival);
    window.addEventListener('qa-arrival-reset', resetArrival);
    schedule();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
