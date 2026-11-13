<script setup lang="ts">
import { Brand } from '@Site/Content/Brand'
import { FooterColumns } from '@Site/Content/Navigation'
</script>

<template>
  <footer id="contact" class="footer closing" aria-labelledby="close-h">
    <div class="wrap">
      <div class="closing__cta close--word">
        <div class="section-head--split">
          <div>
            <h2 id="close-h">Download StreamStudio for Windows</h2>
            <p class="t-lead">Windows 10 or 11, 64-bit, in one installer.</p>
          </div>
          <a class="btn btn--primary" :href="Brand.downloadUrl">{{ Brand.mainAction }}</a>
        </div>
        <p class="close__word" aria-hidden="true">{{ Brand.name }}</p>
      </div>
      <div class="closing__links">
        <div class="grid">
          <div class="span-4 stack-4">
            <a class="nav__logo" href="#top">
              <span class="mark" data-mark="stack" aria-hidden="true"></span>{{ Brand.name }}
            </a>
            <p class="footer__lede">Multistream studio for Windows.</p>
          </div>
          <div v-for="column in FooterColumns" :key="column.title" class="span-2 footer__col">
            <h3>{{ column.title }}</h3>
            <ul>
              <li v-for="link in column.links" :key="link.label">
                <a :href="link.target">{{ link.label }}</a>
              </li>
            </ul>
          </div>
        </div>
        <div class="footer__legal">
          <span>&copy; {{ Brand.year }} {{ Brand.name }}</span>
          <div class="socials"></div>
        </div>
      </div>
    </div>
  </footer>
</template>
