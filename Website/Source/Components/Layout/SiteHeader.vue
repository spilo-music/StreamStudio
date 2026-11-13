<script setup lang="ts">
import accountsScreen from '@Site/Assets/Screens/settings-stream.webp'
import { Brand } from '@Site/Content/Brand'
import { NavigationItems } from '@Site/Content/Navigation'
</script>

<template>
  <header class="nav">
    <div class="wrap nav__bar">
      <a class="skip-link" href="#top">Skip to content</a>
      <a class="nav__logo" href="#top">
        <span class="mark" data-mark="stack" aria-hidden="true"></span>{{ Brand.name }}
      </a>
      <nav class="nav__links" aria-label="Main">
        <div v-for="item in NavigationItems" :key="item.label" class="nav__item">
          <a class="nav__link" :href="item.target">
            {{ item.label }}
            <svg v-if="item.groups.length > 0" class="chev" viewBox="0 0 12 12" aria-hidden="true">
              <path
                d="M3 4.5l3 3 3-3"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </a>
          <div v-if="item.groups.length > 0" class="nav__menu">
            <div class="wrap grid">
              <div v-for="group in item.groups" :key="group.title" class="menu-col span-3">
                <p class="t-label">{{ group.title }}</p>
                <a v-for="link in group.links" :key="link.label" :href="link.target">
                  {{ link.label }}<span>{{ link.description }}</span>
                </a>
              </div>
              <a class="menu-card span-3 start-10" href="#accounts">
                <div class="panel">
                  <img
                    class="frame__img"
                    :src="accountsScreen"
                    alt="The stream settings of StreamStudio"
                  />
                </div>
                <span class="t-card">New: YouTube sign-in</span>
                <span class="t-small muted">Continues on its own</span>
              </a>
            </div>
          </div>
        </div>
      </nav>
      <div class="nav__actions">
        <a class="btn btn--primary" :href="Brand.downloadTarget">{{ Brand.mainAction }}</a>
      </div>
      <button class="nav__toggle" type="button" aria-expanded="false" aria-label="Menu">
        <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
          <path
            d="M2 5h14M2 13h14"
            stroke="currentColor"
            stroke-width="1.6"
            stroke-linecap="round"
          />
        </svg>
      </button>
    </div>
  </header>
</template>
